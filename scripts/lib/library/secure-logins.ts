/** `library/secure-logins`: what it changes, and above all that nobody is ever shut out. */
import assert from 'node:assert/strict';
import { setTimeout as pause } from 'node:timers/promises';

import { type TestServer, USER } from '../test-servers.ts';
import type { Case } from './case.ts';

const OURS = '/etc/ssh/sshd_config.d/00-taskwarrant.conf';
const LATE = '/etc/ssh/sshd_config.d/50-cloud-init.conf';
const KEY = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIB2mY5cV0wq3c0pU8Yc8F4mJm3v7S0l1Yk6m0b9J5x2D anna@laptop';
/** Everything that counts for sshd, to compare it with before. */
const STATE = 'cd /etc/ssh; for f in sshd_config sshd_config.d/*; do [ -f "$f" ] && { echo "$f $(stat -c "%a %U" "$f")"; cat "$f"; }; done; true';
const PASSWORD = /password|keyboard-interactive/;
const BACK_MS = 75_000;

const apply = (server: TestServer, root = 'with-key') => server.run('secure-logins', { do: 'apply', root });
const undo = (server: TestServer) => server.run('secure-logins', { do: 'undo', root: 'with-key' });

/** It ends like this, says this, and the settings are those of before. */
async function leaves(server: TestServer, ran: { readonly exitCode: number | null; readonly output: string; readonly errors: string }, before: string, exitCode: number, says: RegExp): Promise<void> {
  assert.equal(ran.exitCode, exitCode, `${ran.output}\n${ran.errors}`);
  assert.match(ran.output, says);
  assert.equal(await server.sh(STATE), before, 'the settings are as before');
  assert.match(await server.offers(), PASSWORD, 'and count as before');
}

async function refused(server: TestServer, says: RegExp, root = 'with-key'): Promise<void> {
  const before = await server.sh(STATE);
  await leaves(server, await apply(server, root), before, 3, says);
}

/** Changes something for one check, and takes it back. */
async function having(server: TestServer, change: string, back: string, check: () => Promise<void>): Promise<void> {
  await server.sh(change);
  try {
    await check();
  } finally {
    await server.sh(back);
  }
}

async function until(server: TestServer, condition: string): Promise<void> {
  for (const giveUp = performance.now() + BACK_MS; (await server.sh(`if ${condition}; then echo yes; fi`)) !== 'yes'; await pause(100)) assert.ok(performance.now() < giveUp, `never: ${condition}`);
}

export const secureLogins: readonly Case[] = [
  {
    name: 'nobody else has a key: it changes nothing',
    async check(server) {
      // As the images of most providers have it, and two people: one with a key that others could change, one with a password.
      await server.sh(`mkdir -p /etc/ssh/sshd_config.d; echo 'PasswordAuthentication yes' > ${LATE}
        if command -v useradd >/dev/null; then useradd -m -s /bin/sh bob; else adduser -D -s /bin/sh bob; fi; echo 'bob:a-long-password' | chpasswd 2>/dev/null
        mkdir -p /home/bob/.ssh; echo '${KEY}' > /home/bob/.ssh/authorized_keys; chown -R bob /home/bob/.ssh; chmod 700 /home/bob/.ssh`);
      await refused(server, /Nobody but TaskWarrant would get in/);
      await server.sh('rm /home/bob/.ssh/authorized_keys; mkdir -p -m 700 /root/.ssh');
      await having(server, `echo '${KEY}' > /root/.ssh/authorized_keys; chmod 666 /root/.ssh/authorized_keys`, 'chmod 600 /root/.ssh/authorized_keys', () => refused(server, /Nobody but TaskWarrant/));
      await refused(server, /Nobody but TaskWarrant/, 'never');
      await having(server, `sed -i 's/^/command="backup" /' /root/.ssh/authorized_keys`, `sed -i 's/^command="backup" //' /root/.ssh/authorized_keys`, () => refused(server, /Nobody but TaskWarrant/));
    },
  },
  {
    name: 'passwords go, a second run finds it done, and undo brings back every byte',
    async check(server) {
      const before = await server.sh(STATE);
      for (const _ of [1, 2]) {
        const { exitCode, output, errors } = await apply(server);
        assert.equal(exitCode, 0, `${output}\n${errors}`);
        assert.match(output, /Proved with a second login\.\nDONE\..*only with a key/);
        assert.match(output, /root anna@laptop/);
        assert.match(output, /WITHOUT A WAY IN now.*: bob$/m);
        assert.doesNotMatch(await server.offers(), PASSWORD);
      }
      await leaves(server, await undo(server), before, 0, /UNDONE\. Passwords are allowed again/);
      await leaves(server, await undo(server), before, 0, /nothing to undo/);
    },
  },
  {
    name: 'root never: only when somebody else can repair the server',
    async check(server) {
      const before = await server.sh(STATE);
      await refused(server, /Nobody but TaskWarrant/, 'never');
      await server.sh(`echo 'bob ALL=(ALL) ALL' > /etc/sudoers.d/bob; echo '${KEY}' > /home/bob/.ssh/authorized_keys; chown bob /home/bob/.ssh/authorized_keys; chmod 600 /home/bob/.ssh/authorized_keys`);
      const { exitCode, output, errors } = await apply(server, 'never');
      assert.equal(exitCode, 0, `${output}\n${errors}`);
      assert.match(output, /Root: never\./);
      assert.match(await server.sh(`sshd -T | grep '^permitrootlogin'`), /no$/);
      const kept = await apply(server, 'with-key');
      assert.match(kept.output, /Root: never\./, 'it never allows more than before');
      await leaves(server, await undo(server), before, 0, /UNDONE/);
      await server.sh('rm /etc/sudoers.d/bob /home/bob/.ssh/authorized_keys');
    },
  },
  {
    name: 'who could not repair the server does not count',
    async check(server) {
      const field = (at: number, value: string): readonly [string, string] => [`cp -p /etc/shadow /root/shadow; awk -F: -v OFS=: '$1 == "bob" { $${at} = "${value}" } { print }' /root/shadow > /etc/shadow`, 'cp -p /root/shadow /etc/shadow'];
      const nobody = (): Promise<void> => refused(server, /Nobody but TaskWarrant/, 'never');
      const rights = (rule: string): Promise<string> => server.sh(`echo 'bob ALL=${rule}' > /etc/sudoers.d/bob`);
      await server.sh(`echo '${KEY}' > /home/bob/.ssh/authorized_keys; chown bob /home/bob/.ssh/authorized_keys; chmod 600 /home/bob/.ssh/authorized_keys`);
      await rights('(root) NOPASSWD: /bin/ls');
      await nobody();
      await rights('(ALL) ALL, !/bin/ls');
      await nobody();
      // The last rule asks for a password, and there is none.
      await rights('(ALL) NOPASSWD: ALL\nbob ALL=(ALL) ALL');
      await having(server, ...field(2, '*'), nobody);
      await rights('(ALL) ALL');
      await having(server, ...field(2, '*'), nobody);
      // A key that was broken by pasting it, the one of TaskWarrant under another name, and one that counts from one place only.
      const keys = '/home/bob/.ssh/authorized_keys';
      for (const change of [`sed -i 's/^\\(.\\{50\\}\\)/\\1\\n/' ${keys}`, `awk '/taskwarrant$/ { print $1, $2, "bob@laptop" }' /home/${USER}/.ssh/authorized_keys > ${keys}`]) await having(server, `cp -p ${keys} /root/keys; ${change}`, `cp -p /root/keys ${keys}`, nobody);
      await having(server, `echo 'AllowUsers ${USER} bob@127.0.0.1' > /etc/ssh/sshd_config.d/10-bob.conf`, 'rm /etc/ssh/sshd_config.d/10-bob.conf', nobody);
      await having(server, ...field(3, '0'), nobody);
      await having(server, ...field(8, '1'), nobody);
      const two = '/etc/ssh/sshd_config.d/10-bob.conf';
      for (const line of ['PubkeyAuthentication no', 'ForceCommand internal-sftp', 'ChrootDirectory /srv']) await having(server, `printf 'Match User bob\\n  ${line}\\n' > ${two}`, `rm ${two}`, nobody);
      await having(server, `echo 'PermitRootLogin forced-commands-only' > ${two}; rm /etc/sudoers.d/bob`, `rm ${two}`, () => refused(server, /Nobody but TaskWarrant/));
      // Without a password he can still do all when none is asked for.
      await rights('(ALL : ALL) NOPASSWD: ALL');
      await having(server, ...field(2, '*'), async () => {
        const { exitCode, output, errors } = await apply(server, 'never');
        assert.equal(exitCode, 0, `${output}\n${errors}`);
        assert.equal((await undo(server)).exitCode, 0);
      });
      await server.sh('rm /etc/sudoers.d/bob');
      if (await server.sh('if command -v apk >/dev/null; then echo yes; fi') === 'yes') {
        await server.sh('apk add -q doas; addgroup bob wheel; mkdir -p /root/doas; mv /etc/doas.d/* /root/doas/ 2>/dev/null || true; : > /etc/doas.conf');
        for (const rule of ['', 'permit nopass :wheel cmd ls', 'permit :wheel\\ndeny bob', 'permit nopass bob\\npermit bob cmd ls\\ndeny :wheel']) {
          await server.sh(`printf '${rule}\\n' > /etc/doas.conf`);
          await nobody();
        }
        await server.sh(`echo 'permit persist :wheel' > /etc/doas.conf`);
        assert.equal((await apply(server, 'never')).exitCode, 0);
        assert.equal((await undo(server)).exitCode, 0);
        await server.sh('apk del -q doas');
      }
      await server.sh('rm /home/bob/.ssh/authorized_keys');
    },
  },
  {
    name: 'a full disk: it changes nothing, and no file is cut off',
    async check(server) {
      const before = await server.sh(STATE);
      for (const free of [0, 1]) {
        // Without what earlier runs have left there, or its room would be enough.
        await server.sh(`rm -f /run/taskwarrant-logins/*; mount -t tmpfs -o remount,size=$(($(df -k /run | awk 'NR == 2 { print $3 }') + 64))k tmpfs /run; dd if=/dev/zero of=/run/full bs=4k 2>/dev/null || true${free === 0 ? '' : '; truncate -s $(($(stat -c %s /run/full) - 4096)) /run/full'}`);
        const ran = await apply(server);
        await server.sh('rm /run/full; mount -t tmpfs -o remount,size=64m tmpfs /run');
        await leaves(server, ran, before, 3, /Is \/run full/);
      }
    },
  },
  {
    name: 'a second login that fails: taken back',
    async check(server) {
      const before = await server.sh(STATE);
      // Nobody but root may log in while this file is there.
      const closing = server.sh(`n=0; until [ -e ${OURS} ] || [ $n -gt 3000 ]; do n=$((n+1)); sleep 0.01; done; echo closed > /etc/nologin`);
      const ran = await apply(server);
      await closing;
      await server.sh('rm -f /etc/nologin');
      await leaves(server, ran, before, 4, /did not prove it.*\nTAKEN BACK: nobody could log in again/);
    },
  },
  {
    name: 'stopped in the middle: taken back without us',
    async check(server) {
      const before = await server.sh(STATE);
      const stop = new AbortController();
      const closing = server.sh(`n=0; until [ -e ${OURS} ] || [ $n -gt 3000 ]; do n=$((n+1)); sleep 0.01; done; echo closed > /etc/nologin`);
      const running = server.run('secure-logins', { do: 'apply', root: 'with-key' }, stop.signal);
      await closing;
      stop.abort();
      assert.equal((await running).ended, 'stopped');
      await until(server, `[ ! -e ${OURS} ]`);
      await server.sh('rm -f /etc/nologin');
      await pause(1_000);
      assert.equal(await server.sh(STATE), before);
      assert.match(await server.offers(), PASSWORD);
    },
  },
  {
    name: 'what somebody set up with care is left alone',
    async check(server) {
      const [main, keep] = ['/etc/ssh/sshd_config', '/root/sshd_config'];
      const added = (lines: string): readonly [string, string] => [`cp -p ${main} ${keep}; printf '${lines}' >> ${main}`, `cp -p ${keep} ${main}`];
      await having(server, ...added('\\nMatch User bob\\n  PasswordAuthentication yes\\n'), () => refused(server, /These lines hold[^]*sshd_config, line \d+: +PasswordAuthentication yes/));
      await having(server, ...added('\\nMatch Address 10.0.0.0/8\\n  PermitRootLogin yes\\n'), () => refused(server, /PermitRootLogin yes/));
      await having(server, ...added('\\nMatch Address 10.0.0.0/8\\n  PasswordAuthentication=yes\\n'), () => refused(server, /sshd_config, line \d+: PasswordAuthentication yes/));
      await having(server, ...added('\\nMatch Address 10.0.0.0/8\\n  PubkeyAuthentication no\\n'), () => refused(server, /PubkeyAuthentication no/));
      // Settings in a file that another file names, and in one that only counts inside a "Match".
      const loose = `mkdir -p /etc/ssh/more; printf 'PasswordAuthentication yes\\n' > /etc/ssh/more/loose.conf; printf 'Match Address 10.0.0.0/8\\n  PasswordAuthentication yes\\n' > /etc/ssh/more/place.conf`;
      await server.sh(loose);
      await having(server, ...added('\\nMatch Address 10.0.0.0/8\\n  Include more/loose.conf\\n'), () => refused(server, /more\/loose\.conf, line 1: PasswordAuthentication yes/));
      await having(server, `echo 'Include /etc/ssh/more/place.conf' > /etc/ssh/sshd_config.d/10-more.conf`, 'rm /etc/ssh/sshd_config.d/10-more.conf', () => refused(server, /more\/place\.conf, line 2: PasswordAuthentication yes/));
      await server.sh('rm -r /etc/ssh/more');
      await having(server, `echo 'AuthenticationMethods publickey,password' > /etc/ssh/sshd_config.d/10-two.conf`, 'rm /etc/ssh/sshd_config.d/10-two.conf', () => refused(server, /several proofs/));
      await having(server, `echo 'AuthorizedKeysFile /nowhere' > /etc/ssh/sshd_config.d/10-pending.conf`, 'rm /etc/ssh/sshd_config.d/10-pending.conf', () => refused(server, /did not load them yet/));
      await having(server, `echo 'AllowUsers bob' > /etc/ssh/sshd_config.d/10-pending.conf`, 'rm /etc/ssh/sshd_config.d/10-pending.conf', () => refused(server, /did not load them yet/));
      await having(server, `echo 'Nonsense yes' > /etc/ssh/sshd_config.d/10-bad.conf`, 'rm /etc/ssh/sshd_config.d/10-bad.conf', () => refused(server, /wrong already/));
      await having(server, `echo 'PasswordAuthentication yes' > /etc/ssh/sshd_config.d/00-first.conf`, 'rm /etc/ssh/sshd_config.d/00-first.conf', async () => leaves(server, await apply(server), await server.sh(STATE), 4, new RegExp(`no effect for .*${USER}`)));
    },
  },
  {
    name: 'without files of their own in sshd_config: it stands at the top, and goes again',
    async check(server) {
      await having(server, 'cp -p /etc/ssh/sshd_config /root/sshd_config; pam=$(sshd -T | grep "^usepam yes" || true); sed -i "/^[Ii]nclude/d; 1i PasswordAuthentication yes" /etc/ssh/sshd_config; echo "$pam" >> /etc/ssh/sshd_config', 'cp -p /root/sshd_config /etc/ssh/sshd_config', async () => {
        const before = await server.sh(STATE);
        for (const _ of [1, 2]) assert.equal((await apply(server)).exitCode, 0);
        assert.doesNotMatch(await server.offers(), PASSWORD);
        // Nobody can say any more where our lines end, so the rest of the file must not go with them.
        await server.sh(`cp -p /etc/ssh/sshd_config /root/marked; sed -i 's/^# END taskwarrant$/& (ours)/' /etc/ssh/sshd_config`);
        const changed = await server.sh(STATE);
        for (const ran of [await undo(server), await apply(server)]) {
          assert.equal(ran.exitCode, 3, ran.output);
          assert.match(ran.output, /Somebody changed the lines that stand around/);
          assert.equal(await server.sh(STATE), changed);
        }
        await server.sh('cp -p /root/marked /etc/ssh/sshd_config');
        await leaves(server, await undo(server), before, 0, /UNDONE/);
      });
    },
  },
];
