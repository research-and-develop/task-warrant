/** `library/check-server`: each point once as it should be, once as a problem and once out of sight. */
import assert from 'node:assert/strict';

import { type TestServer, USER } from '../test-servers.ts';
import type { Case } from './case.ts';
import { CLOCK, DOCKER, GONE, NFT, UFW } from './pretending.ts';

const KEY = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIB2mY5cV0wq3c0pU8Yc8F4mJm3v7S0l1Yk6m0b9J5x2D anna@laptop';

function says(output: string, ...lines: readonly RegExp[]): void {
  for (const line of lines) assert.match(output, line);
}

/** The short form has every problem and all that was not seen, each in a line, and nothing else. */
async function sameInShort(server: TestServer, full: string): Promise<void> {
  const { exitCode, output, errors } = await server.run('check-server', { show: 'problems' });
  const wanted = full.split('\n').filter((line) => /^(PROBLEM|NOT SEEN) /.test(line));
  assert.deepEqual([exitCode, errors, output.trimEnd().split('\n')], [0, '', wanted.length === 0 ? ['OK        No problem was found'] : wanted]);
}

export const checkServer: readonly Case[] = [
  {
    name: 'finds what is wrong',
    async check(server) {
      await server.sh(`${DOCKER}
        adduser_() { if command -v useradd >/dev/null; then useradd -m -s /bin/sh "$1"; else adduser -D -s /bin/sh "$1"; fi; }
        adduser_ bob; echo 'bob:a-long-password' | chpasswd 2>/dev/null; adduser_ eve; sed -i 's/^eve:[^:]*:/eve::/' /etc/shadow
        adduser_ toor; sed -i 's/^toor:\\([^:]*\\):[0-9]*:/toor:\\1:0:/' /etc/passwd
        mkdir -p /etc/ssh/sshd_config.d; printf 'PasswordAuthentication yes\\nPermitRootLogin yes\\n' > /etc/ssh/sshd_config.d/10-loose.conf
        echo x > /etc/loose.conf; chmod 666 /etc/loose.conf; touch /run/reboot-required
        mkdir -p /run/sshd; $(command -v sshd) -p 5432 -o PidFile=/run/second.pid`);
      const { exitCode, output, errors } = await server.run('check-server', { show: 'all' });
      assert.deepEqual([exitCode, errors], [0, '']);
      says(output, /PROBLEM {3}These can log in with a password:.* bob/, /PROBLEM {3}Root may log in with a password/, /Keys besides ours: none/, /PROBLEM {3}Accounts without a password: eve/, /PROBLEM {3}More accounts are root: toor/,
        /PROBLEM {3}Updates are not installed by themselves/, /PROBLEM {3}A restart is due/, /PROBLEM {3}No firewall runs here/, /5432\/tcp\(sshd\)/, /PROBLEM {3}Open to the network.*5432 \(PostgreSQL\)/,
        /PROBLEM {3}These containers could take over or read the whole server: portainer monitor tunnel$/m, /PROBLEM {3}Everybody can change these files: \/etc\/loose\.conf/);
      await sameInShort(server, output);
      // Ours is not among the keys of others, and every problem but a container that may need it says what to do.
      assert.ok(!output.includes('taskwarrant'), output);
    },
  },
  {
    name: 'and says so when it is right',
    async check(server) {
      await server.sh(`${UFW}\n${GONE('docker')}
        for who in eve toor; do sed -i "/^$who:/d" /etc/passwd /etc/shadow; done
        kill $(cat /run/second.pid)
        rm /etc/ssh/sshd_config.d/10-loose.conf /etc/loose.conf /run/reboot-required
        mkdir -p -m 700 /root/.ssh; echo '${KEY}' > /root/.ssh/authorized_keys; chmod 600 /root/.ssh/authorized_keys`);
      assert.equal((await server.run('secure-logins', { do: 'apply', root: 'with-key' })).exitCode, 0);
      const updates = await server.run('automatic-updates', { do: 'apply' });
      assert.equal(updates.exitCode, 0, updates.output);
      const { output } = await server.run('check-server', { show: 'all' });
      says(output, /OK {8}Nobody can log in over SSH with a password/, /OK {8}Root can log in over SSH only with a key/, /root: anna@laptop/, /OK {8}No key is weak/, /OK {8}SSH knows the new encryption/, /OK {8}No account is without a password/, /OK {8}Only root is root/,
        /OK {8}Updates are installed by themselves/, /OK {8}A firewall runs here: ufw/, /OK {8}No database or the like is open/, /OK {8}No settings or programs can be changed by everybody/);
      assert.doesNotMatch(output, /OK {8}.*restart is due.*PROBLEM/);
      await sameInShort(server, output);
    },
  },
  {
    name: 'what only looks right is not OK',
    async check(server) {
      // Somebody who may only send files, a place with a password, a firewall with one rule, a newer kernel, updates that nobody starts, and a Docker that fails.
      await server.sh(`${DOCKER}\n${GONE('ufw')}\n${NFT('accept', 'ip saddr 192.0.2.7 reject')}
        sed -i 's/^  .inspect.*/  inspect*) exit 1 ;;/' /usr/local/bin/docker
        if command -v useradd >/dev/null; then useradd -M -s /sbin/nologin files; else adduser -D -H -s /sbin/nologin files; fi; echo 'files:a-long-password' | chpasswd 2>/dev/null
        cp -p /etc/ssh/sshd_config /root/sshd_config; printf '\\nMatch User files\\n  PasswordAuthentication yes\\nMatch Address 10.0.0.0/8\\n  PermitRootLogin yes\\n' >> /etc/ssh/sshd_config
        mkdir -p /boot; touch "/boot/vmlinuz-$(uname -r)" "/boot/vmlinuz-99.0.0-$(uname -r | sed 's/.*-//')"
        if command -v apt-get >/dev/null; then systemctl stop apt-daily-upgrade.timer; echo 'deb nonsense' > /etc/apt/sources.list.d/bad.list
        elif command -v apk >/dev/null; then rc-service -q crond stop; cp /etc/apk/world /root/world; echo 'no-such-package-anywhere' >> /etc/apk/world
        else systemctl stop dnf5-automatic.timer dnf-automatic.timer 2>/dev/null || true; fi`);
      const { output } = await server.run('check-server', { show: 'all' });
      says(output, /PROBLEM {3}These can log in with a password:.* files/, /PROBLEM {3}Certain people or places are allowed more.*PasswordAuthentication yes.*PermitRootLogin yes/, /PROBLEM {3}No firewall runs here/, /PROBLEM {3}Updates are not installed by themselves/, /NOT SEEN {2}whether a container could take over/,
        /PROBLEM {3}Open to the network, and seldom meant for everybody: 5432 \(PostgreSQL\)$/m);
      assert.doesNotMatch(output, /OK {8}(Nobody can log in|No container|A firewall|Updates are)/);
      if (await server.sh('if command -v dnf >/dev/null; then echo dnf; fi') === '') says(output, /NOT SEEN {2}which updates are waiting: \S+ reports an error/, /PROBLEM {3}A restart is due/);
      await server.sh(`${NFT('drop', 'tcp dport 22 accept')}\nrm -f /etc/apt/sources.list.d/bad.list /boot/vmlinuz-99.0.0-*; [ ! -f /root/world ] || cp /root/world /etc/apk/world; cp -p /root/sshd_config /etc/ssh/sshd_config`);
      const right = (await server.run('check-server', { show: 'all' })).output;
      says(right, /OK {8}A firewall runs here: nftables/, /OK {8}Nobody can log in over SSH with a password/);
      if (await server.sh('if command -v dnf >/dev/null; then echo dnf; fi') === '') says(right, /OK {8}No restart is due/);
    },
  },
  {
    name: 'right after a start nobody knows yet whether the clock is right',
    async check(server) {
      // With sudo, Rocky and Alma don't look where the programs lie that pretend.
      if (await server.sh(`if [ -d /run/systemd/system ] && sudo sh -c 'echo "$PATH"' | grep -q '^/usr/local/'; then echo yes; fi`) !== 'yes') return;
      for (const [age, line] of [[60, /NOT SEEN {2}whether the clock is kept right: its service started/], [3_600, /PROBLEM {3}The clock is not kept right/]] as const) {
        await server.sh(CLOCK(age));
        says((await server.run('check-server', { show: 'problems' })).output, line);
      }
      await server.sh(GONE('timedatectl', 'systemctl'));
    },
  },
  {
    name: 'without sudo nothing out of sight is OK',
    async check(server) {
      await server.sh(`rm /etc/sudoers.d/taskwarrant-${USER}`);
      const { exitCode, output } = await server.run('check-server', { show: 'all' });
      assert.equal(exitCode, 0);
      says(output, /Without sudo/, /NOT SEEN {2}who can log in over SSH/, /NOT SEEN {2}accounts without a password/, /NOT SEEN {2}whether a firewall runs/, /NOT SEEN {2}files that everybody can change/);
      assert.doesNotMatch(output, /OK {8}(Nobody|Root|No key|No account|A firewall|No settings)/);
    },
  },
];
