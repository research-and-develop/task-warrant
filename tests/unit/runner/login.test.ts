/** The real `ssh` logs in to a server on this computer, and nobody but the service has the key. */
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { userInfo } from 'node:os';
import path from 'node:path';
import { describe, it, type TestContext } from 'node:test';

import type { Language } from '../../../src/core/scripts/header.ts';
import type { Login } from '../../../src/core/servers/login.ts';
import { keyOf, lineOf, newKey } from '../../../src/ssh/index.ts';
import { type SshServerOptions, startSshServer } from '../../lib/ssh/server.ts';
import { until } from '../local/support.ts';
import { ON_WINDOWS, place, scriptOf } from './support.ts';
import { KIND } from './ssh-here.ts';

async function server(t: TestContext, options: SshServerOptions = {}, kind: 'hybrid' | 'old' = KIND) {
  const ssh = await startSshServer(kind, options);
  t.after(() => ssh.close());
  const kept = newKey();
  const key = keyOf(kept);
  assert.ok(key !== null);
  ssh.keys.add(lineOf(key));
  const login: Login = { user: 'deploy', address: '127.0.0.1', port: ssh.port, identity: ssh.identity, isOld: kind === 'old', key };
  return { ssh, kept, login };
}

const logsIn = (body: string, language: Language = 'bash', more: readonly string[] = []) => scriptOf(body, { language, more: [language === 'node' ? '// login: ssh' : '# login: ssh', ...more] });

const CALLS: Readonly<Record<Language, string>> = {
  bash: 'ssh "$TWARRANT_TARGET" "df -h"; exit $?',
  sh: 'ssh "$TWARRANT_TARGET" "df -h"; exit $?',
  python3: 'import os, subprocess, sys\nsys.exit(subprocess.run(["ssh", os.environ["TWARRANT_TARGET"], "df -h"]).returncode)',
  node: 'process.exitCode = require("node:child_process").spawnSync("ssh", [process.env.TWARRANT_TARGET, "df -h"], { stdio: "inherit" }).status;',
};

describe('a script that logs in', { concurrency: 4 }, () => {
  for (const [language, body] of Object.entries(CALLS) as readonly (readonly [Language, string])[]) {
    it(`gets the answer and the exit code of the server, in ${language}`, async (t) => {
      const { ssh, login } = await server(t, { run: () => ({ code: 7, out: '82%\n', err: 'one disk is missing\n' }) });
      const ran = await place().run(logsIn(body, language), { login });
      assert.ok(ran.ended === 'by_itself', JSON.stringify(ran));
      assert.deepEqual([ran.exitCode, ran.output, ran.errors.replaceAll('\r', ''), ssh.commands, ran.isAllGone, ran.isRemoved], [7, '82%\n', 'one disk is missing\n', ['df -h'], true, true]);
    });
  }

  it('hands over what comes from its input, such as a password', async (t) => {
    const { login } = await server(t, { run: async (_, input) => ({ code: 0, out: `got ${(await input).length}\n` }) });
    const ran = await place().run(logsIn('printf "%s\\n" "$DB_PASSWORD" | ssh "$TWARRANT_TARGET" "read -r password"', 'bash', ['# secret: DB_PASSWORD']), { login, secretOf: () => 'geheim-geheim' });
    assert.ok(ran.ended === 'by_itself' && ran.output === 'got 14\n', JSON.stringify(ran));
  });

  it('never has the key: not in a file, not in a variable, and what leads to it is gone afterwards', async (t) => {
    const { kept, login } = await server(t);
    const { run, base, left } = place();
    const ran = await run(logsIn('cat ../login/* ../programs/* "$HOME"/.ssh/* 2>/dev/null; env; ssh "$TWARRANT_TARGET" true && echo in', 'bash'), { login });
    assert.ok(ran.ended === 'by_itself' && ran.output.endsWith('in\n'), JSON.stringify(ran));
    const secret = Buffer.from(kept, 'base64');
    for (const form of [kept.slice(60, 100), secret.subarray(40, 70).toString('hex'), 'PRIVATE']) assert.ok(!ran.output.includes(form), form);
    assert.deepEqual([left(), existsSync(base)], [[], true]);
  });

  it('may do so 32 times at once', async (t) => {
    const { ssh, login } = await server(t);
    const ran = await place().run(logsIn('for i in $(seq 32); do ssh "$TWARRANT_TARGET" "$i" || echo failed & done; wait'), { login });
    assert.ok(ran.ended === 'by_itself' && ran.output === '' && ran.errors === '', JSON.stringify(ran));
    assert.deepEqual([ssh.logins, new Set(ssh.commands).size], [32, 32]);
  });

  it('ends with its login when it is stopped', async (t) => {
    let isGone = false;
    const { ssh, login } = await server(t, { run: async (_, __, gone) => { await gone; isGone = true; return { code: 0 }; } });
    const stop = new AbortController();
    const running = place().run(logsIn('ssh "$TWARRANT_TARGET" sleep'), { login, signal: stop.signal });
    await until(() => ssh.commands.length === 1);
    stop.abort();
    const ran = await running;
    await until(() => isGone);
    assert.deepEqual([ran.ended, ran.ended !== 'not_started' && ran.isAllGone], ['stopped', true]);
  });

  it('is not started when there is no way into its target', async () => {
    assert.deepEqual(await place().run(logsIn('echo')), { ended: 'not_started', why: 'no_login' });
  });
});

describe('ssh refuses, and nothing is sent,', { concurrency: 4 }, () => {
  const CHECK = 'ssh -o LogLevel=INFO "$TWARRANT_TARGET" secret-command; echo "$?"';

  it('a server with another identity', async (t) => {
    const { ssh, login } = await server(t);
    ssh.reinstall();
    const ran = await place().run(logsIn(CHECK), { login });
    assert.ok(ran.ended === 'by_itself' && ran.output === '255\n' && ran.errors.includes('Host key verification failed'), JSON.stringify(ran));
    assert.deepEqual([ssh.logins, ssh.commands], [0, []]);
  });

  it('one that only knows the old exchange, unless that was allowed', async (t) => {
    const { ssh, login } = await server(t, {}, 'old');
    const ran = await place().run(logsIn(CHECK), { login: { ...login, isOld: false } });
    assert.ok(ran.ended === 'by_itself' && ran.output === '255\n' && ran.errors.includes('no matching key exchange method'), JSON.stringify(ran));
    const allowed = await place().run(logsIn(CHECK), { login });
    assert.ok(allowed.ended === 'by_itself' && allowed.output === '0\n' && allowed.errors === '', JSON.stringify(allowed));
    assert.deepEqual(ssh.commands, ['secret-command']);
  });

  it('every other server, and a login without our key', async (t) => {
    const { ssh, login } = await server(t);
    const ran = await place().run(logsIn(`ssh -p ${ssh.port} deploy@127.0.0.1 x; echo "$?"\nssh -o IdentityAgent=none "$TWARRANT_TARGET" x; echo "$?"`), { login });
    assert.ok(ran.ended === 'by_itself' && ran.output === '255\n255\n', JSON.stringify(ran));
    assert.deepEqual(ssh.commands, []);
  });
});

/** The other tests talk to a server of our own. This one is that of OpenSSH, which most servers have. */
const SSHD = [process.env['TWARRANT_TEST_SSHD'], '/usr/sbin/sshd'].find((place) => place !== undefined && existsSync(place));
if (SSHD !== undefined) {
  it('the server of OpenSSH lets it in, with a hybrid exchange', async (t) => {
    const { outer, run } = place();
    const folder = path.join(outer, 'sshd');
    mkdirSync(folder, { mode: 0o700 });
    const key = keyOf(newKey());
    assert.ok(key !== null);
    writeFileSync(path.join(folder, 'keys'), `${lineOf(key)}\n`, { mode: 0o600 });
    execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-f', path.join(folder, 'host')]);
    const port = 20_000 + (process.pid % 20_000);
    writeFileSync(path.join(folder, 'config'), [`Port ${port}`, 'ListenAddress 127.0.0.1', `HostKey "${folder}/host"`, 'PidFile none', `AuthorizedKeysFile "${folder}/keys"`, 'StrictModes no', 'UsePAM no', 'PasswordAuthentication no', 'Subsystem sftp internal-sftp', ''].join('\n'));
    const sshd = spawn(SSHD, ['-D', '-e', '-f', path.join(folder, 'config')], { stdio: ['ignore', 'ignore', 'pipe'] });
    t.after(() => sshd.kill());
    let said = '';
    sshd.stderr.on('data', (text) => { said += String(text); });
    await until(() => said.includes('Server listening')).catch(() => assert.fail(`it doesn't listen: ${said} ${sshd.exitCode}`));
    const [kind = '', blob = ''] = readFileSync(path.join(folder, 'host.pub'), 'utf8').split(' ');
    const login = { user: userInfo().username, address: '127.0.0.1', port, identity: `${kind} ${blob}`, isOld: false, key };
    const ran = await run(logsIn('ssh "$TWARRANT_TARGET" "echo in; exit 3"'), { login });
    assert.ok(ran.ended === 'by_itself' && ran.exitCode === 3 && ran.output === 'in\n', `${JSON.stringify(ran)} ${said}`);
    const there = path.join(outer, 'there');
    const copied = await run(logsIn(`echo over > here\nscp -q here "$TWARRANT_TARGET:${there}"\nprintf 'get "${there}" back\\n' | sftp -q -b - "$TWARRANT_TARGET" > /dev/null\ncat back`), { login });
    assert.ok(copied.ended === 'by_itself' && copied.output === 'over\n', JSON.stringify(copied));
    assert.ok(readdirSync(outer).length > 0);
  });
} else {
  // Left out on purpose, and only there: Git for Windows has none.
  it('there is no server of OpenSSH here to try with', () => {
    assert.ok(process.env['CI'] === undefined || ON_WINDOWS, 'on GitHub\'s Linux there has to be one');
  });
}
