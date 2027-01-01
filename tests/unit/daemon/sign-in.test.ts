/** Setup, unlock and the changes, as the operator sees them, over a real pipe. */
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, it } from 'node:test';

import { readAudit } from '../../../src/audit/index.ts';
import type { OperatorDesk } from '../../../src/core/operator/desk.ts';
import { Quota, serveOperator } from '../../../src/link/index.ts';
import { addKey, type DataFolder, ensureOperatorKey, identityOf, listen } from '../../../src/local/index.ts';
import { agentOf, DISK, madeUp, SLOW, setUp, start, twarrant } from './support.ts';
import { atWork, Operator, PASSWORD } from './sign-in.support.ts';

const logOf = (folder: DataFolder) => readAudit(path.join(folder.path, 'audit', 'log.db'), { unconfirmed: false, last: 99 });
const eventsOf = (folder: DataFolder) => logOf(folder).flatMap((line) => (line.kind === 'event' ? [line] : []));
const status = async (folder: DataFolder) => (await twarrant(folder, 'status')).out.join('\n');

describe('setup', () => {
  it('asks until the password is good and the same twice, shows the secrets aside, and happens once', async (t) => {
    const folder = setUp('claude');
    const { io } = await start(t, folder, madeUp);
    assert.match(io.stdout.join('\n'), /no sign-in yet[^]*index\.js' setup/);
    assert.match(await status(folder), /sign-in +not set up/);
    const operator = new Operator(folder);
    const early = await operator.runs(['unlock'], []);
    assert.deepEqual([early.exitCode, early.err], [1, 'twarrant unlock: there is no sign-in yet: run "twarrant setup"']);

    const done = await operator.takesFactor(['setup'], [[/New/, 'too short'], [/New/, 'a\u{308}'.repeat(14)], [/New/, 'x'.repeat(257)], [/New/, PASSWORD], [/again/, 'something else'], [/New/, PASSWORD], [/again/, PASSWORD]]);
    assert.deepEqual([done.exitCode, done.err], [0, '']);
    assert.match(done.seen, /has 9 characters.*has 14 characters.*too long.*not the same.*█.*type this secret there:\n.*  (?:[A-Z2-7]{4} ){7}[A-Z2-7]{4}\n/s);
    assert.equal(done.seen.includes(PASSWORD), false);
    assert.doesNotMatch(done.kept, /█|[A-Z2-7]{4}[ -][A-Z2-7]{4}/, 'secrets only on the second screen');
    assert.doesNotMatch(await status(folder), /sign-in|factor/);
    const file = readFileSync(path.join(folder.path, 'sign-in'), 'utf8');
    for (const secret of [PASSWORD, ...operator.recovery.map((code) => code.replaceAll('-', '')), 'claude']) assert.equal(file.includes(secret), false);

    const again = await operator.runs(['setup'], []);
    assert.match(again.err, /there is a sign-in already/);
    assert.deepEqual(eventsOf(folder).map(({ event }) => event), ['service_started', 'sign_in_changed']);
  });

  it('stopped with Ctrl+C anywhere, nothing is there, and it can begin again', async (t) => {
    const folder = setUp();
    await start(t, folder, madeUp);
    const operator = new Operator(folder);
    for (const script of [[[/New/, null]], [[/New/, PASSWORD], [/again/, null]], [[/New/, PASSWORD], [/again/, PASSWORD], [/app shows/, '000000'], [/app shows/, null]]] as const) {
      const { exitCode, err, left } = await operator.runs(['setup'], script);
      assert.deepEqual([exitCode, err, left], [1, 'twarrant setup: nothing was opened or changed', 0]);
    }
    assert.equal(existsSync(path.join(folder.path, 'sign-in')), false);
    assert.equal((await operator.setsUp()).exitCode, 0);
  });

  it('in a small window it says so and shows the secret alone', async (t) => {
    const folder = setUp();
    await start(t, folder, madeUp);
    const operator = new Operator(folder);
    const { exitCode, seen } = await operator.takesFactor(['setup'], [[/New/, PASSWORD], [/again/, PASSWORD]], { rows: 10, columns: 80 });
    assert.equal(exitCode, 0);
    assert.match(seen, /window is too small.*has 80 columns and 10 rows, and needs 76 and 19\./);
    assert.equal(seen.includes('█'), false);
  });

  it('Enter alone draws it again, larger window or not, and a wrong code says so beside it', async (t) => {
    const folder = setUp();
    await start(t, folder, madeUp);
    const size = { rows: 18, columns: 76 };
    const { exitCode, seen } = await new Operator(folder).takesFactor(['setup'], [[/New/, PASSWORD], [/again/, PASSWORD], [/app shows/, () => { size.rows = 19; return ''; }], [/app shows/, '000000']], size);
    assert.equal(exitCode, 0);
    const [small, first, second] = seen.split(/The code that the app shows now: \n/);
    assert.match(small ?? '', /too small/);
    assert.doesNotMatch(first ?? '', /too small|wrong/);
    assert.match(second ?? '', /█.*That was wrong/s);
    assert.equal((first ?? '').split('\n').filter((line) => /[█▀▄]/.test(line)).length, 17, 'and one more row, of border');
  });

  it('a damaged sign-in opens nothing, can\'t be set up over, and says what to do', async (t) => {
    const folder = setUp();
    writeFileSync(path.join(folder.path, 'sign-in'), '{"file":');
    const { io } = await start(t, folder, madeUp);
    assert.match(io.stdout.join('\n'), /damaged/);
    assert.match(await status(folder), /sign-in +DAMAGED/);
    const operator = new Operator(folder);
    for (const command of ['setup', 'unlock', 'password']) assert.match((await operator.runs([command], [])).err, /damaged.*delete the file "sign-in"/, command);
  });
});

describe('unlock', () => {
  it('opens for whom it names, and nobody else, until the time it showed', async (t) => {
    const { folder, operator } = await atWork(t, 'claude', 'codex');
    const [claude, codex] = [agentOf(t, folder, 'claude'), agentOf(t, folder, 'codex')];
    assert.deepEqual(await claude.scripts({}), { status: 'locked' });
    const { exitCode, out, seen } = await operator.unlocks('claude', '--for', '30m');
    assert.equal(exitCode, 0);
    assert.match(seen, /Servers +all: db-01, web-01\nScripts +all 4, and those that you trust later\nCan change +pack-notes\nOpens for +claude \(NEW\)\nNew, closed +codex\nOpen +until \d{4}-\d\d-\d\d \d\d:\d\d \(30 minutes\)\n/);
    assert.match(out, /^open for claude, until .* \(30 minutes\)$/);
    assert.equal((await claude.scripts({})).status, 'ok');
    const nothing = await codex.scripts({});
    assert.deepEqual(nothing.status === 'ok' && nothing.scripts, []);
    assert.equal((await codex.plan(DISK)).status, 'denied');
    const opened = eventsOf(folder).at(-1);
    assert.deepEqual(opened?.event === 'session_opened' && [opened.agents, opened.factor], [['claude'], 'recovery_code']);
    const left = Date.parse(/until (\S+)/.exec(await status(folder))?.[1] ?? '') - Date.now();
    assert.ok(left > 29 * 60_000 && left <= 30 * 60_000);
  });

  it('proposes those of the last time; a key made since then is new and stays closed; --all takes everybody', async (t) => {
    const { folder, operator } = await atWork(t, 'claude', 'codex');
    const first = await operator.runs(['unlock'], [...operator.signIn(), [/^Which agents\?/, ''], [/^Which agents\?/, 'claude, codex'], [/^Enter opens it/, '']]);
    assert.equal(first.exitCode, 0, first.err);
    addKey(folder, identityOf('helper'));
    const second = await operator.unlocks();
    assert.match(second.seen, /Opens for +claude, codex\nNew, closed +helper\n/);
    assert.deepEqual(await agentOf(t, folder, 'helper').scripts({}), { status: 'ok', servers: [], scripts: [], next: null });
    const all = await operator.unlocks('--all', '--for', 'never');
    assert.match(all.seen, /Opens for +claude, codex, helper \(NEW\)\nOpen +WITHOUT AN END\n/);
    assert.match(await status(folder), /open, until never/);
  });

  it('other names at the last question change it, and are shown again before anything opens', async (t) => {
    const { operator } = await atWork(t, 'claude', 'codex');
    const { exitCode, seen, out } = await operator.runs(['unlock', 'claude'], [
      ...operator.signIn(), [/Enter opens it/, 'codex'], [/Enter opens it/, 'nobody'], [/^Which agents/, 'NOT A NAME!'], [/^Which agents/, '--all'], [/^Enter opens it/, 'codex'], [/^Enter opens it/, ''],
    ]);
    assert.equal(exitCode, 0);
    assert.match(seen, /No key: nobody\./);
    assert.match(out, /^open for codex, /);
  });

  it('Ctrl+C leaves it as it was, and so does a wrong password three times', async (t) => {
    const { folder, operator } = await atWork(t, 'claude');
    assert.deepEqual((await operator.runs(['unlock', 'claude'], [...operator.signIn(), [/Enter opens it/, null]])).err, 'twarrant unlock: nothing was opened or changed');
    const wrong = [[/^Password/, 'not the right one'], [/code/, '123456']] as const;
    const { exitCode, err, seen } = await operator.runs(['unlock', 'claude'], [...wrong, ...wrong, ...wrong]);
    assert.equal(exitCode, 1);
    assert.match(err, /^twarrant unlock: the password or the code was wrong three times, and nothing was opened or changed\. If it is lost for good and you have a backup: /);
    assert.equal(seen.match(/is wrong/g)?.length, 2);
    assert.match(await status(folder), /locked/);
    const next = await operator.unlocks('claude');
    assert.match(next.seen, /Since the last sign-in: 3 attempts with a wrong password/);
    const failed = eventsOf(folder).find(({ event }) => event === 'sign_in_failed');
    assert.deepEqual(failed?.event === 'sign_in_failed' && [failed.reason, failed.count], ['wrong_password', 3]);
  });

  it('says when codes are paused, that a recovery code works, and that somebody knew the password', async (t) => {
    const { operator } = await atWork(t, ...Array.from({ length: 30 }, (_, at) => `agent-${at}`));
    const wrong = [[/^Password/, PASSWORD], [/code/, '000000']] as const;
    await operator.runs(['unlock'], [...wrong, ...wrong, ...wrong]);
    const paused = await operator.runs(['unlock'], [...wrong, ...wrong, ...wrong]);
    assert.match(paused.err, /too many wrong codes.*count again at \d{4}-.*recovery code works now/);
    const { exitCode, seen } = await operator.unlocks('agent-1');
    assert.equal(exitCode, 0);
    assert.match(seen, /5 attempts with a wrong code and the RIGHT PASSWORD.*used up now\. \d codes? left.*and 9 more/s);
  });

  it('over an open session it says how many jobs it stops, and stops them', async (t) => {
    const { folder, operator } = await atWork(t, 'claude');
    await operator.unlocks('claude');
    const agent = agentOf(t, folder, 'claude');
    const plan = await agent.plan(SLOW);
    await agent.run({ plan_id: plan.status === 'planned' ? plan.plan_id : '' });
    assert.match((await operator.unlocks()).seen, /\nSTOPS +1 job\n/);
    assert.match(await status(folder), /jobs +0 running/);
  });

  it('a lock while somebody thinks about the last question wins', async (t) => {
    const { folder, operator } = await atWork(t, 'claude');
    const { exitCode, err } = await operator.runs(['unlock', 'claude'], [...operator.signIn(), [/Enter opens it/, async () => { await twarrant(folder, 'lock'); return ''; }]]);
    assert.equal(exitCode, 1);
    assert.match(err, /the sign-in is over/);
    assert.match(await status(folder), /locked/);
  });

  it('after a lock it opens again without a restart, and that nothing can be recorded opens nothing', async (t) => {
    const { folder, operator } = await atWork(t, 'claude');
    await operator.unlocks('claude');
    await twarrant(folder, 'lock');
    assert.equal((await operator.unlocks()).exitCode, 0);
    const other = new DatabaseSync(path.join(folder.path, 'audit', 'log.db'));
    other.exec('BEGIN IMMEDIATE');
    const { exitCode, err } = await operator.unlocks();
    other.close();
    assert.equal(exitCode, 1);
    assert.match(err, /audit log could not be written.*everything is locked/);
    assert.match(await status(folder), /session +locked/);
  });

  it('a service from before the sign-in is not asked for one', async (t) => {
    const folder = setUp();
    ensureOperatorKey(folder);
    const old = { status: 'locked', until: null, agents: 0, running: 0, unconfirmed: 0, unrecorded: 0, log_full: 0, format: 1 };
    const quota = new Quota({ pace: { burst: 9, perSecond: 9 }, callsInProgress: 9 }, () => 0);
    const listener = await listen(folder, ({ channel }) => serveOperator(channel, { quota, isWelcome: () => true }, { summary: () => old as never, lock: assert.fail, servers: () => assert.fail() }, {} as OperatorDesk));
    t.after(() => listener.close());
    const { exitCode, err } = await new Operator(folder).runs(['unlock'], []);
    assert.equal(exitCode, 1);
    assert.match(err, /older version: start twarrantd again/);
  });

  it('an agent without any key, wrong options and no terminal', async (t) => {
    const { folder, operator } = await atWork(t);
    assert.match((await operator.runs(['unlock'], operator.signIn())).err, /no agent has a key yet/);
    for (const args of [['--all', 'claude'], ['--for', '0m'], ['--for', '8'], ['--for', '4000d'], ['--for', 'forever'], ['Claude'], ['--for', '']]) {
      assert.equal((await operator.runs(['unlock', ...args], [])).exitCode, 2, args.join(' '));
    }
    for (const command of [['setup'], ['unlock'], ['password'], ['second-factor'], ['second-factor', 'new'], ['second-factor', 'off'], ['second-factor', 'add', 'laptop'], ['second-factor', 'remove', 'app']]) {
      const { exitCode, out, err } = await twarrant(folder, ...command);
      assert.deepEqual([exitCode, out], [1, []]);
      assert.match(err.join(), /needs a terminal/);
    }
    for (const args of [['on'], ['new', 'off'], ['add'], ['remove'], ['add', 'app'], ['add', 'My-Key'], ['add', '-x'], ['remove', 'a b'], ['remove', 'one', 'two'], ['new', 'x']]) assert.equal((await operator.runs(['second-factor', ...args], [])).exitCode, 2);
  });
});

describe('the changes', () => {
  it('a new password locks, and only the new one works', async (t) => {
    const { folder, operator } = await atWork(t, 'claude');
    await operator.unlocks('claude');
    const next = 'staple battery horse correct';
    const { exitCode, seen } = await operator.runs(['password'], [...operator.signIn(), [/This change locks.*Enter goes on/, ''], [/New/, next], [/again/, next]]);
    assert.equal(exitCode, 0);
    assert.match(seen, /used up once the change is done/);
    assert.match(await status(folder), /session +locked/);
    operator.password = next;
    assert.equal((await operator.unlocks()).exitCode, 0);
  });

  it('a new phone: the old codes count until the end, and none of them after', async (t) => {
    const { folder, operator } = await atWork(t, 'claude');
    const [old, oldRecovery] = [operator.recovery.at(-1), operator.recovery];
    const interrupted = await operator.runs(['second-factor', 'new'], [...operator.signIn(), [/app shows now/, null]]);
    assert.equal(interrupted.exitCode, 1);
    oldRecovery.push(old ?? '');
    const { exitCode, err } = await operator.takesFactor(['second-factor', 'new'], operator.signIn());
    assert.deepEqual([exitCode, err], [0, ''], 'the code of the interrupted try still counts');
    const { err: refused } = await operator.runs(['unlock', 'claude'], Array.from({ length: 3 }, () => [[/^Password/, PASSWORD], [/code/, oldRecovery[1] ?? '']] as const).flat());
    assert.match(refused, /password or the code was wrong/);
    assert.equal((await operator.unlocks('claude')).exitCode, 0);
    assert.deepEqual(eventsOf(folder).flatMap((line) => (line.event === 'sign_in_changed' ? [line.what] : [])), ['set_up', 'second_factor_new']);
  });

  it('the second factor off, seen in the status, and on again', async (t) => {
    const { folder, operator } = await atWork(t, 'claude');
    assert.equal((await operator.runs(['second-factor', 'off'], [...operator.signIn(), [/Type "off"/, 'yes']])).exitCode, 1);
    assert.equal((await operator.runs(['second-factor', 'off'], [...operator.signIn(), [/Type "off"/, 'off']])).exitCode, 0);
    assert.match(await status(folder), /second factor +OFF/);
    assert.match((await operator.runs(['second-factor', 'off'], [])).err, /off already/);
    const only = [[/^Password/, PASSWORD]] as const;
    assert.equal((await operator.runs(['unlock', 'claude'], [...only, [/Enter opens it/, '']])).exitCode, 0);
    assert.equal((await operator.takesFactor(['second-factor', 'new'], [...only, [/This change locks/, '']])).exitCode, 0);
    assert.doesNotMatch(await status(folder), /OFF/);
  });
});
