/** `library/automatic-updates`: on, really updating, and off again with everything as before. */
import assert from 'node:assert/strict';

import type { TestServer } from '../test-servers.ts';
import type { Case } from './case.ts';

/** All settings about updates. */
const STATE = `for f in /etc/apt/apt.conf.d/* /etc/dnf/automatic.conf /etc/periodic/daily/* /var/lib/taskwarrant/*; do if [ -f "$f" ]; then echo "$f"; cat "$f"; fi; done
  if [ -d /run/systemd/system ]; then for t in apt-daily apt-daily-upgrade dnf-automatic dnf5-automatic; do echo "$t $(systemctl is-enabled $t.timer 2>/dev/null || true) $(systemctl is-active $t.timer || true)"; done; else rc-update show | sort; rc-service crond status 2>&1 || true; fi`;

async function done(server: TestServer, what: 'apply' | 'undo', says: RegExp): Promise<void> {
  const { exitCode, output, errors } = await server.run('automatic-updates', { do: what });
  assert.equal(exitCode, 0, `${output}\n${errors}`);
  assert.match(output, says);
}

/** A timer of a package that stays is known from now on, and off. */
const known = (state: string): string => state.replaceAll(/^(dnf\S*) (?:disabled|not-found)? ?inactive$/gm, '$1');

/** Runs it, and takes it back: then all is as before. */
async function andBack(server: TestServer): Promise<void> {
  const before = await server.sh(STATE);
  await done(server, 'apply', /DONE/);
  assert.notEqual(await server.sh(STATE), before);
  await done(server, 'undo', /UNDONE/);
  assert.equal(known(await server.sh(STATE)), known(before));
}

async function refuses(server: TestServer, says: RegExp): Promise<void> {
  const before = await server.sh(STATE);
  const { exitCode, output } = await server.run('automatic-updates', { do: 'apply' });
  assert.equal(exitCode, 3, output);
  assert.match(output, says);
  assert.equal(await server.sh(STATE), before);
}

const waiting = async (server: TestServer): Promise<string> => /^.*(?:updates are waiting|others).*$/m.exec((await server.run('check-server', { show: 'all' })).output)?.[0] ?? 'nothing said';

export const automaticUpdates: readonly Case[] = [
  {
    name: 'on, twice the same, and undo brings everything back',
    async check(server) {
      const before = await server.sh(STATE);
      await done(server, 'undo', /nothing to undo/);
      await done(server, 'apply', /DONE/);
      const on = await server.sh(STATE);
      assert.notEqual(on, before);
      await done(server, 'apply', /DONE/);
      assert.equal(await server.sh(STATE), on);
      await done(server, 'undo', /UNDONE/);
      assert.equal(known(await server.sh(STATE)), known(before));
    },
  },
  {
    name: 'its daily turn installs what waits, and after that nothing for security is left',
    async check(server) {
      await done(server, 'apply', /DONE/);
      const before = await waiting(server);
      await server.sh(`if command -v unattended-upgrade >/dev/null; then unattended-upgrade
        elif [ -d /etc/periodic/daily ]; then run-parts /etc/periodic/daily
        else for t in dnf5-automatic dnf-automatic; do if systemctl cat $t.service >/dev/null 2>&1; then systemctl start --no-block $t.service; sleep 2; n=0
          # An update of dbus cuts off whoever waits with systemctl, and the update goes on.
          while [ $n -lt 100 ] && ! systemctl is-active $t.service | grep -qx inactive; do n=$((n+1)); sleep 1; done; break; fi; done; fi >/dev/null 2>&1`);
      const after = await waiting(server);
      assert.match(after, /^OK/, `${before}\n${after}`);
    },
  },
  {
    name: 'what somebody switched on already is left alone',
    async check(server) {
      await done(server, 'undo', /UNDONE/);
      await server.sh(`if command -v apt-get >/dev/null; then apt-get install -y unattended-upgrades; echo 'APT::Periodic::Unattended-Upgrade "1";' > /etc/apt/apt.conf.d/20auto-upgrades
        elif [ -d /etc/periodic/daily ]; then printf '#!/bin/sh\\napk -U upgrade\\n' > /etc/periodic/daily/mine; chmod 755 /etc/periodic/daily/mine; rc-service crond start
        else dnf install -y dnf5-plugin-automatic || dnf install -y dnf-automatic; printf '[commands]\\napply_updates = yes\\n' > /etc/dnf/automatic.conf; for t in dnf5-automatic dnf-automatic; do if systemctl cat $t.timer >/dev/null 2>&1; then systemctl enable --now $t.timer; break; fi; done; fi >/dev/null 2>&1`);
      const before = await server.sh(STATE);
      await done(server, 'apply', /already, so NOTHING CHANGED/);
      await done(server, 'undo', /nothing to undo/);
      assert.equal(await server.sh(STATE), before);
    },
  },
  {
    name: 'what is switched on and never started is not taken for done, and undo leaves it as it was',
    async check(server) {
      // Ubuntu and Debian: the timers are off. Alpine: crond starts with the system, and is stopped. The others: the timer only looks.
      await server.sh(`if command -v apt-get >/dev/null; then systemctl disable --now apt-daily-upgrade.timer
        elif [ -d /etc/periodic/daily ]; then printf '#!/bin/sh\\n# apk upgrade\\n' > /etc/periodic/daily/mine; rc-service crond stop
        else sed -i 's/^apply_updates.*/apply_updates = no/' /etc/dnf/automatic.conf; fi >/dev/null 2>&1`);
      await andBack(server);
      await server.sh(`if [ -d /etc/periodic/daily ]; then rc-update del crond default; rc-service crond start; fi >/dev/null 2>&1`);
      await andBack(server);
    },
  },
  {
    name: 'a timer that somebody has forbidden, and a system that nobody has tried: it changes nothing',
    async check(server) {
      await server.sh('cp -L /etc/os-release /root/os-release; rm /etc/os-release; sed "s/^ID=.*/ID=kali/" /root/os-release > /etc/os-release');
      await refuses(server, /\(kali\) was never tried/);
      await server.sh('cp /root/os-release /etc/os-release');
      if (await server.sh('if [ -d /run/systemd/system ]; then echo yes; fi') !== 'yes') return;
      await server.sh(`if command -v apt-get >/dev/null; then t=apt-daily-upgrade.timer; else for t in dnf5-automatic.timer dnf-automatic.timer; do if systemctl cat $t >/dev/null 2>&1; then break; fi; done; fi; systemctl disable --now $t; systemctl mask $t`);
      await refuses(server, /systemctl unmask/);
    },
  },
];
