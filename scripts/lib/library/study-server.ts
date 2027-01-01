/** `library/study-server`: what it names, and that no password is ever in it. */
import assert from 'node:assert/strict';

import { USER } from '../test-servers.ts';
import type { Case } from './case.ts';
import { DOCKER, NGINX, SECRET } from './pretending.ts';

const MOST = 20 * 1024;

/** Passwords at the places where servers really have them. */
const PLANTED = `${DOCKER}
${NGINX}
DB_PASSWORD=${SECRET} nohup sh -c 'sleep 600; : ${SECRET}' >/dev/null 2>&1 &
mkdir -p /run/sshd; $(command -v sshd) -p 5433 -o PidFile=/run/${SECRET}
mkdir -p /etc/cron.d /etc/crontabs /etc/periodic/daily /srv/shop /opt/tools
echo '5 4 * * * root mysqldump -p${SECRET} shop' > /etc/cron.d/backup
echo 'MAILTO=${SECRET}@example.com' >> /etc/cron.d/backup
echo 'DB_PASSWORD=${SECRET}' > /srv/shop/.env
echo '${SECRET}' > /srv/shop/compose.yml
if [ -d /run/systemd/system ]; then
  printf '[Unit]\\nDescription=${SECRET}\\n[Service]\\nEnvironment=TOKEN=${SECRET}\\nExecStart=/bin/sleep 600\\n' > /etc/systemd/system/shop-worker.service
  printf '[Unit]\\nDescription=${SECRET}\\n[Service]\\nType=oneshot\\nExecStart=/bin/false\\n' > /etc/systemd/system/shop-broken.service
  systemctl daemon-reload; systemctl start shop-worker; systemctl start shop-broken 2>/dev/null || true
fi`;

export const studyServer: readonly Case[] = [
  {
    name: 'names what runs there, and gives no password away',
    async check(server) {
      await server.sh(PLANTED);
      const { exitCode, output, errors } = await server.run('study-server');
      assert.deepEqual([exitCode, errors], [0, '']);
      assert.ok(!output.includes(SECRET), output);
      for (const part of ['shop-db | postgres:17 | Up 3 days', 'projects of compose: shop', 'volumes: 2', 'nodes: web-01 (Ready Leader) web-02 (Ready)', 'stacks: shop', 'shop_web | nginx:1.29 | 2/2', '   shop.example', '   www.shop.example', '   one.example', 'docker: 29.1.3', `${USER} (/home/${USER})`, '/etc/cron.d/backup: 1', '/srv: shop', 'sshd']) assert.ok(output.includes(part), `${part} is missing in\n${output}`);
      assert.match(output, /^run: .*(cron|crond)/m);
      for (const port of [/^tcp \S*:22 (sshd|systemd)$/m, /^tcp \S*:5433 sshd$/m]) assert.match(output, port);
      assert.doesNotMatch(output, /NOT SEEN/);
      if (/^timers: /m.test(output)) assert.match(output, /^failed: .*shop-broken/m);
    },
  },
  {
    name: 'a large server fits into one answer',
    async check(server) {
      await server.sh(`for n in $(seq 1 400); do mkdir -p "/srv/a-folder-with-a-name-that-is-long-$n"; echo '* * * * * root true' > "/etc/cron.d/a-job-with-a-name-that-is-long-$n"; done
        sed -i 's/^case "\\$\\*" in/case "$*" in ps\\\\ -a*|service*) for n in $(seq 1 900); do echo "a-container-with-a-long-name-$n | registry.example:5000\\/team\\/image:1.2.3 | Up 3 days | 0.0.0.0:80->80\\/tcp"; done; exit ;;/' /usr/local/bin/docker`);
      const { exitCode, output } = await server.run('study-server');
      assert.equal(exitCode, 0);
      assert.ok(output.length < MOST, `${output.length} characters`);
      assert.match(output, /\.\.\. and \d+ more/);
      assert.doesNotMatch(output, /left out/);
      assert.match(output, /== FOLDERS/);
    },
  },
  {
    name: 'without sudo it says what it did not see',
    async check(server) {
      await server.sh(`rm /etc/sudoers.d/taskwarrant-${USER}`);
      const { exitCode, output } = await server.run('study-server');
      assert.equal(exitCode, 0);
      assert.match(output, /NOT SEEN: whatever needs sudo/);
      assert.match(output, /NOT SEEN: its sites/);
      assert.ok(!output.includes(SECRET));
    },
  },
];
