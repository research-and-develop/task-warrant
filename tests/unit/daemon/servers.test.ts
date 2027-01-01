/** `twarrant servers` and `secrets`, with the real `ssh` and a server on this computer. */
import assert from 'node:assert/strict';
import { appendFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it, type TestContext } from 'node:test';

import type { CliProcess } from '../../../src/cli/command.ts';
import { createEnvironment } from '../../../src/environment/index.ts';
import { RUN_LIMITS, runScript } from '../../../src/runner/index.ts';
import { startSshServer } from '../../lib/ssh/server.ts';
import { scriptText } from '../core/scripts/support.ts';
import { temporaryFolder } from '../local/support.ts';
import { KIND } from '../runner/ssh-here.ts';
import { hostWith } from '../runner/support.ts';
import { atWorkWith } from './sign-in.support.ts';
import { agentOf, nobody, twarrant } from './support.ts';

/** Never the one of whoever runs the tests. */
const HOME = temporaryFolder().path;
for (const name of ['HOME', 'USERPROFILE']) process.env[name] = HOME;
const KNOWN = path.join(HOME, '.ssh', 'known_hosts');
mkdirSync(path.dirname(KNOWN));

const SECRET = 'geheim-geheim';
const LINE = /^ {3}(ecdsa-sha2-nistp384 \S+ taskwarrant)$/m;
const GOES_ON = [/^Enter goes on, Ctrl\+C ends it: $/, ''] as const;
const NO_END = [/^Until when does it work\?/, 'never'] as const;
const TRIES = [/^Enter tries the login/, ''] as const;
const reallyRuns: CliProcess['runScript'] = (order, base, signal) => runScript(order, { base, host: hostWith(), limits: RUN_LIMITS }, signal);

async function withServer(t: TestContext, kind: 'hybrid' | 'old' = KIND) {
  const ssh = await startSshServer(kind, { run: (command) => ({ code: 0, out: `ran ${command}\n` }) });
  t.after(() => ssh.close());
  const all = await atWorkWith(t, ['claude'], createEnvironment, reallyRuns);
  const { operator } = all;
  operator.runScript = reallyRuns;
  const to = `deploy@127.0.0.1:${ssh.port}`;
  /** As somebody does it on the server. */
  const letIn = (seen: string) => { ssh.keys.add(LINE.exec(seen)?.[1] ?? assert.fail(seen)); return ''; };
  const adds = (name = 'web-01') => operator.runs(['servers', 'add', name, to], [GOES_ON, ...operator.signIn(), [TRIES[0], letIn]]);
  return { ...all, ssh, to, letIn, adds };
}

describe('servers', { concurrency: 4 }, () => {
  it('from the first look to a script of an agent there', async (t) => {
    const { operator, folder, ssh, to, letIn } = await withServer(t);
    const added = await operator.runs(['servers', 'add', 'web-01', to], [GOES_ON, ...operator.signIn(), TRIES, [/^Enter tries again/, letIn]]);
    assert.deepEqual([added.exitCode, added.left], [0, 0], added.err);
    assert.match(added.seen, /^Identity {3}SHA256:[A-Za-z0-9+/]{43} {2}\(ED25519\)\n {11}Your own ssh doesn't know this server yet[^]*\n {3}ssh-keygen -lf \/etc\/ssh\/ssh_host_ed25519_key\.pub\n/m);
    assert.match(added.seen, /doesn't take our key[^]*\nssh says: {2}[^\n]*Permission denied/);
    assert.match(added.out, /^web-01 is ready\.\nNothing is unlocked now[^]*\n {3}node .* unlock --data .*\n$/);
    assert.match((await twarrant(folder, 'servers')).err.join(), /locked, so nobody can read them/);

    const file = path.join(temporaryFolder().path, 'look.sh');
    writeFileSync(file, scriptText({ name: 'look', more: ['# login: ssh', '# secret: DB_PASSWORD'], body: 'ssh "$TWARRANT_TARGET" "df -h"\necho "with $DB_PASSWORD"' }));
    assert.equal((await operator.runs(['trust', file], [[/^Enter trusts it/, ''], ...operator.signIn()])).exitCode, 0);
    const opened = await operator.runs(['unlock', 'claude'], [...operator.signIn(), [/^Enter opens it/, '']]);
    assert.match(opened.seen, /^Servers +all: web-01$[^]*^Missing +DB_PASSWORD\. No server has that/m);
    const agent = agentOf(t, folder, 'claude');
    const listed = await agent.scripts({});
    assert.deepEqual(listed.status === 'ok' && listed.scripts.map(({ script, targets }) => [script, targets]), [['look', []]], 'it waits for the secret');
    const set = await operator.runs(['secrets', 'set', 'DB_PASSWORD', 'web-01'], [...operator.signIn(), [/^DB_PASSWORD for web-01: $/, 'short'], [/^DB_PASSWORD for/, SECRET], NO_END]);
    assert.deepEqual([set.exitCode, set.out], [0, 'DB_PASSWORD is set for web-01. It has no end. Your agents\' scripts get it from now on.']);
    assert.match(set.seen, /has 5 characters\. It needs at least 8/);

    const plan = await agent.plan({ script: 'look', target: 'web-01', arguments: {} });
    const job = await agent.run({ plan_id: plan.status === 'planned' ? plan.plan_id : assert.fail(plan.status) });
    const ended = await agent.status({ job_id: 'job_id' in job ? job.job_id : assert.fail(job.status) }, nobody);
    assert.ok(ended.status === 'succeeded' && 'output' in ended, JSON.stringify(ended));
    assert.equal(ended.output, 'ran df -h\nwith [DB_PASSWORD]\n');
    assert.deepEqual(ssh.commands, ['exit', 'df -h']);

    const [list, json, audit, notices] = [await twarrant(folder, 'servers'), await twarrant(folder, 'servers', '--json'), await twarrant(folder, 'audit'), await twarrant(folder, 'notices')];
    assert.deepEqual(list.out, [`web-01  ${to}  ${KIND === 'old' ? 'OLD ENCRYPTION  ' : ''}DB_PASSWORD`]);
    assert.deepEqual(JSON.parse(json.out[0] ?? ''), { name: 'web-01', login: { user: 'deploy', address: '127.0.0.1', port: ssh.port, identity: ssh.identity, is_old: KIND === 'old' }, secrets: ['DB_PASSWORD'], ends: { DB_PASSWORD: 'never' } });
    for (const { out } of [audit, notices]) assert.match(out.join('\n'), /server added: web-01[^]*secret DB_PASSWORD set on web-01/);
    const everywhere = [JSON.stringify([added, opened, set, list, json, audit, notices]), ...readdirSync(folder.path, { recursive: true, withFileTypes: true }).filter((one) => one.isFile()).map((one) => readFileSync(path.join(one.parentPath, one.name), 'latin1'))];
    assert.deepEqual(everywhere.filter((text) => text.includes(SECRET)), []);
  });

  it('installed again: refused until somebody confirms the new identity, and then it takes the same line', async (t) => {
    const { operator, ssh, adds, letIn } = await withServer(t);
    const line = LINE.exec((await adds()).seen)?.[1];
    ssh.reinstall();
    const checked = await operator.runs(['servers', 'check', 'web-01'], [...operator.signIn(), [/^Enter tries again/, null]]);
    assert.equal(checked.exitCode, 1);
    assert.match(checked.seen, /ANOTHER SERVER answers there/);
    assert.match(checked.err, /web-01 is kept, but its login was not proved/);
    const changed = await operator.runs(['servers', 'change', 'web-01'], [...operator.signIn(), GOES_ON, [/^Enter tries again/, letIn]]);
    assert.match(changed.seen, /^Before {5}SHA256:\S+ {2}\(ED25519\)\nIdentity {3}SHA256:/m);
    assert.deepEqual([changed.exitCode, changed.out, LINE.exec(changed.seen)?.[1]], [0, 'web-01 is ready. Its key and its secrets are the same as before.', line]);
  });

  // An older ssh has no exchange in common with our server after its upgrade.
  if (KIND === 'hybrid') it('with only the old exchange: said, marked, and over by itself after the upgrade', async (t) => {
    const { operator, folder, ssh, adds } = await withServer(t, 'old');
    assert.match((await adds('old-01')).seen, /OLD ENCRYPTION: this server doesn't offer the new one[^]*update-crypto-policies --set DEFAULT:PQ/);
    await operator.unlocks('claude');
    const marked = async () => (await twarrant(folder, 'servers')).out.join().includes('OLD ENCRYPTION');
    const before = await operator.runs(['servers', 'check', 'old-01'], operator.signIn());
    assert.deepEqual([before.out, await marked()], ['old-01 is ready.', true]);
    ssh.upgrade('hybrid');
    const after = await operator.runs(['servers', 'check', 'old-01'], operator.signIn());
    assert.match(after.seen, /was upgraded and can do the new encryption/);
    assert.deepEqual([after.exitCode, await marked()], [0, false]);
  });

  it('is compared with what the own ssh has on record', async (t) => {
    const { operator, ssh, to } = await withServer(t);
    const place = `[127.0.0.1]:${ssh.port}`;
    appendFileSync(KNOWN, `${place} ${ssh.identity}\n`);
    const same = await operator.runs(['servers', 'add', 'web-01', to], [[GOES_ON[0], null]]);
    assert.match(same.seen, /The same as your own ssh has on record/);
    assert.match(same.err, /nothing was opened or changed/);
    ssh.reinstall();
    const other = await operator.runs(['servers', 'add', 'web-01', to], [[/^Type "yes"/, ''], [/^Type "yes"/, null]]);
    assert.match(other.seen, /NOT the one that your own ssh has on record[^]*SOMEBODY ELSE ANSWERS/);
    assert.equal(other.exitCode, 1);
  });

  it('nobody answers: nothing is asked, and nothing changes', async (t) => {
    const { operator, ssh, to } = await withServer(t);
    await ssh.close();
    const { exitCode, err } = await operator.runs(['servers', 'add', 'web-01', to], []);
    assert.equal(exitCode, 1);
    assert.match(err, /no SSH server answers there/);
  });

  it('lets us in again after everything here was lost, with the key from the backup', async (t) => {
    const here = await withServer(t);
    assert.equal((await here.adds()).exitCode, 0);
    const copies = path.join(temporaryFolder().path, 'copies');
    let key = '';
    const on = await here.operator.runs(['backup', 'on', copies], [...here.operator.signIn(), [/^Paste it here/, (seen) => { key = /^ {2}([A-Z2-7-]{69})$/m.exec(seen)?.[1] ?? assert.fail(seen); return key; }]]);
    assert.equal(on.exitCode, 0, on.err);
    const { operator } = await atWorkWith(t, ['claude'], createEnvironment, reallyRuns);
    const back = await operator.runs(['restore', copies], [...operator.signIn(), [/^Recovery key/, key], [/^Enter brings it back/, '']]);
    assert.equal(back.exitCode, 0, back.err);
    const checked = await operator.runs(['servers', 'check', 'web-01'], operator.signIn());
    assert.deepEqual([checked.exitCode, here.ssh.keys.size], [0, 1], checked.err);
    assert.match(checked.out, /web-01/);
  });

  it('a name without an address, changes of secrets, and what is taken away', async (t) => {
    const { operator, folder } = await withServer(t);
    assert.equal((await operator.runs(['servers', 'add', 'this-pc'], operator.signIn())).exitCode, 0);
    const again = await operator.runs(['servers', 'add', 'this-pc'], operator.signIn());
    assert.match(again.err, /there is a server this-pc already/);
    const none = await operator.runs(['secrets', 'set', 'API_KEY', 'this-pc', 'web-09'], operator.signIn());
    assert.match(none.err, /there is no server web-09/);
    const set = await operator.runs(['secrets', 'set', 'API_KEY', 'this-pc'], [...operator.signIn(), [/^API_KEY for/, SECRET], NO_END]);
    assert.match(set.seen, /No trusted script asks for API_KEY so far/);
    assert.match((await operator.runs(['servers', 'check', 'this-pc'], operator.signIn())).err, /only a name/);
    const removed = await operator.runs(['servers', 'remove', 'this-pc'], [...operator.signIn(), [/^This forgets this-pc and its secrets \(API_KEY\), and stops/, '']]);
    assert.deepEqual([removed.exitCode, removed.out], [0, 'this-pc is removed.']);
    assert.equal(readdirSync(path.join(folder.path, 'vault')).length, 1, 'only the newest is kept');
  });

  it('a vault that is gone: said at the unlock, and begun anew only by who says so', async (t) => {
    const { operator, folder } = await withServer(t);
    await operator.runs(['servers', 'add', 'this-pc'], operator.signIn());
    rmSync(path.join(folder.path, 'vault'), { recursive: true });
    assert.match((await operator.runs(['unlock', 'claude'], operator.signIn())).err, /damaged or gone/);
    const ASKED = /is DAMAGED or gone[^]*Enter begins a new one/;
    assert.equal((await operator.runs(['servers', 'add', 'other'], [...operator.signIn(), [ASKED, null]])).exitCode, 1);
    assert.equal((await operator.runs(['servers', 'add', 'other'], [...operator.signIn(), [ASKED, '']])).exitCode, 0);
    assert.equal((await operator.unlocks('claude')).exitCode, 0);
  });
});

it('a command line that is wrong does nothing', async () => {
  const folder = temporaryFolder();
  for (const args of [
    ['servers', 'ad'], ['servers', 'add'], ['servers', 'add', 'Web 01'], ['servers', 'add', 'web-01', 'deploy'], ['servers', 'add', 'web-01', '-oProxyCommand=x@y'], ['servers', 'add', 'web-01', 'a@b:0'],
    ['servers', 'check', 'web-01', 'a@b'], ['servers', 'add', 'web-01', '--new-user'], ['servers', 'add', 'web-01', 'root@b', '--new-user'], ['servers', 'check', 'web-01', '--new-user'], ['servers', 'add', 'web-01', '--json'],
    ['secrets'], ['secrets', 'set'], ['secrets', 'set', 'db_password', 'web-01'], ['secrets', 'set', 'DB_PASSWORD'], ['secrets', 'set', 'DB_PASSWORD', '$(x)'], ['secrets', 'list', 'A', 'b'],
  ]) assert.equal((await twarrant(folder, ...args)).exitCode, 2, args.join(' '));
});
