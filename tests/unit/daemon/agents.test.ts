/** Agents and the scripts that somebody really trusted, against `twarrantd` in this process. Only the running is made up. */
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { it, type TestContext } from 'node:test';

import type { CliProcess } from '../../../src/cli/command.ts';
import type { Order } from '../../../src/runner/index.ts';
import { scriptText } from '../core/scripts/support.ts';
import { temporaryFolder } from '../local/support.ts';
import { GOOD_LEFT, GOOD_RUN } from '../service/fakes.ts';
import { atWorkWith } from './sign-in.support.ts';
import { agentOf, nobody, start, twarrant, placed } from './support.ts';

async function atWork(t: Pick<TestContext, 'after'>, ...clients: string[]) {
  const orders: (Order & { readonly folder: string })[] = [];
  const runScript: CliProcess['runScript'] = async (order, folder) => {
    orders.push({ ...order, folder });
    return GOOD_RUN;
  };
  const all = await atWorkWith(t, clients, placed, runScript);
  const place = path.join(temporaryFolder().path, 'scripts');
  mkdirSync(place);
  const write = (name: string, options: Parameters<typeof scriptText>[0] = {}) => {
    writeFileSync(path.join(place, `${name}.sh`), scriptText({ name, ...options }));
  };
  /** All that is new in there. */
  const trusts = (count: number) => all.operator.runs(['trust', place], [...Array.from({ length: count }, () => [/^Enter trusts it/, ''] as const), ...all.operator.signIn()]);
  return { ...all, orders, write, trusts };
}

type Agent = ReturnType<typeof agentOf>;

async function runs(agent: Agent, script: string, args = {}) {
  const plan = await agent.plan({ script, target: 'web-01', arguments: args });
  if (plan.status !== 'planned') return plan;
  const job = await agent.run({ plan_id: plan.plan_id });
  return 'job_id' in job ? agent.status({ job_id: job.job_id }, nobody) : job;
}

const listed = async (agent: Agent) => {
  const answer = await agent.scripts({});
  return answer.status === 'ok' ? answer.scripts.map(({ script }) => script) : answer.status;
};

it('an agent gets what was trusted, runs our copy, and sees a new version at once', async (t) => {
  const { folder, operator, orders, write, trusts } = await atWork(t, 'claude');
  const claude = agentOf(t, folder, 'claude');
  write('report', { body: 'echo one', more: ['# arg: limit number 1 9'] });
  assert.match((await trusts(1)).out, /^Trusted: report\. No agent can run that yet: "twarrant unlock" opens it\.$/);
  await operator.unlocks('claude');
  // What lies in the repository doesn't matter any more.
  write('report', { body: 'echo harmful' });
  const answer = await runs(claude, 'report', { limit: 3 });
  assert.ok('job_id' in answer);
  assert.deepEqual(answer, { status: 'succeeded', ...GOOD_LEFT, job_id: answer.job_id, script: 'report', version: answer.version, target: 'web-01' });
  assert.deepEqual(orders.map(({ script, target, args, folder: at }) => [script.text.includes('echo one'), target, args, at]), [[true, 'web-01', { limit: 3 }, path.join(folder.path, 'runs')]]);

  write('report', { body: 'echo two' });
  write('later');
  assert.match((await trusts(2)).out, /^Trusted: later, report\. Open right now for claude\.$/);
  assert.deepEqual(await listed(claude), ['later', 'report']);
  assert.equal((await runs(claude, 'report')).status, 'succeeded');
  assert.equal(orders.at(-1)?.script.text.includes('echo two'), true);

  const log = (await twarrant(folder, 'audit', '--json')).out.map((line) => JSON.parse(line) as Record<string, unknown>).filter(({ kind }) => kind === 'job');
  assert.deepEqual(log.map(({ script, checksum, exit_code: exitCode, status }) => [script, String(checksum).length, exitCode, status]), Array(2).fill(['report', 64, 0, 'succeeded']));
  assert.notEqual(log[0]?.['checksum'], log[1]?.['checksum']);
  // The agent learns what a script is for, and not how it does it or where it lies.
  const told = JSON.stringify([answer, await claude.scripts({})]);
  for (const never of ['echo', folder.path, JSON.stringify(folder.path).slice(1, -1), String(log[1]?.['checksum'])]) assert.equal(told.includes(never), false, never);
});

it('a copy that was changed on the disk does not run, and both sides learn why', async (t) => {
  const { folder, operator, service, orders, write, trusts } = await atWork(t, 'claude');
  write('a');
  await trusts(1);
  await operator.unlocks('claude');
  const [line] = (await twarrant(folder, 'scripts', '--json')).out;
  const { checksum } = JSON.parse(line ?? '') as { readonly checksum: string };
  writeFileSync(path.join(folder.path, 'scripts', checksum), 'something else');
  const claude = agentOf(t, folder, 'claude');
  const answer = await runs(claude, 'a');
  assert.deepEqual([answer.status, 'code' in answer && answer.code, orders.length], ['failed', 'copy_damaged', 0]);

  // Then the list too, and a service that has read neither before.
  assert.doesNotMatch((await operator.unlocks()).seen, /DAMAGED/, 'a header that was read once is known');
  service.process.stop();
  await service.exitCode;
  await start(t, folder, placed);
  assert.match((await operator.unlocks()).seen, /Scripts +none yet[^\n]+\nDAMAGED +trusted scripts that can't be read stay closed: twarrant scripts\n/);
  const copies = path.join(folder.path, 'scripts');
  writeFileSync(path.join(copies, readFileSync(path.join(copies, 'list'), 'utf8').trim()), 'damaged');
  assert.match((await operator.unlocks()).seen, /\nDAMAGED /);
  assert.deepEqual(await listed(claude), []);
});

it('an unlock can open less, says so, and the next one opens everything again', async (t) => {
  const { folder, operator, write, trusts } = await atWork(t, 'claude');
  const claude = agentOf(t, folder, 'claude');
  const nothing = await operator.unlocks('claude');
  assert.match(nothing.seen, /Scripts +none yet\. Those that you trust later count too\nOpens for/);
  for (const name of ['a', 'b']) write(name);
  write('c', { changes: 'deletes logs' });
  await trusts(3);
  assert.deepEqual(await listed(claude), ['a', 'b', 'c']);

  const reading = await operator.unlocks('--read-only');
  assert.match(reading.seen, /Scripts +2 that only read, and those that you trust later\. 1 script that can change something: closed\nCan change +nothing, they say\n/);
  assert.deepEqual([await listed(claude), (await runs(claude, 'c')).status], [['a', 'b'], 'denied']);

  const some = await operator.unlocks('--only', 'c, a');
  assert.match(some.seen, /Scripts +only a, c\nCan change +c\n/);
  assert.deepEqual(await listed(claude), ['a', 'c']);

  const none = await operator.unlocks('--only', 'c', '--read-only');
  assert.match(none.seen, /Scripts +only none\. 1 script that can change something: closed\n/);
  assert.deepEqual(await listed(claude), []);

  const wrong = await operator.runs(['unlock', '--only', 'a,x'], operator.signIn());
  assert.deepEqual([wrong.exitCode, wrong.err], [1, 'twarrant unlock: not trusted: x. "twarrant scripts" lists those that are. Nothing was opened']);
  for (const only of ['', ' , ', 'A', '../a']) assert.equal((await operator.runs(['unlock', '--only', only], [])).exitCode, 2, only);

  assert.match((await operator.unlocks()).seen, /Scripts +all 3, and those that you trust later\nCan change +c\n/);
  assert.deepEqual(await listed(claude), ['a', 'b', 'c']);
});

it('an unlock can open only some servers, and names each of them', async (t) => {
  const { folder, operator, write, trusts } = await atWork(t, 'claude');
  const claude = agentOf(t, folder, 'claude');
  write('a');
  await trusts(1);
  const servers = async () => { const answer = await claude.scripts({}); return answer.status === 'ok' ? answer.servers : answer.status; };
  for (const [on, wanted] of [['web-01', ['web-01']], ['w*', ['web-01']], ['db-01, web-01', ['db-01', 'web-01']]] as const) {
    const { seen } = await operator.unlocks('claude', '--on', on);
    assert.match(seen, wanted.length === 1 ? /^Servers +only web-01\. 1 other, and one that you add later: closed$/m : /^Servers +only db-01, web-01\. One that you add later: closed$/m);
    assert.deepEqual(await servers(), wanted);
  }
  await operator.unlocks('--on', 'web-01', '--read-only', '--only', 'a');
  assert.equal((await runs(claude, 'a')).status, 'succeeded');
  assert.deepEqual(await claude.plan({ script: 'a', target: 'db-01', arguments: {} }), { status: 'denied' });
  assert.deepEqual(await claude.plan({ script: 'a', targets: ['web-01', 'db-01'], arguments: {} }), { status: 'denied', targets: ['db-01'] });

  const wrong = await operator.runs(['unlock', '--on', 'web-01,x-*,y'], operator.signIn());
  assert.deepEqual([wrong.exitCode, wrong.err], [1, 'twarrant unlock: no server fits x-*, y. "twarrant servers" lists them while it is open. Nothing was opened']);
  for (const on of ['', ' , ', 'WEB', 'a;b', '/etc/*']) assert.equal((await operator.runs(['unlock', '--on', on], [])).exitCode, 2, on);
  await operator.unlocks();
  assert.deepEqual(await servers(), ['db-01', 'web-01']);
});

it('an untrusted script is out of the list at once, and a restart keeps what is trusted', async (t) => {
  const { folder, operator, service, write, trusts } = await atWork(t, 'claude');
  for (const name of ['a', 'b']) write(name);
  await trusts(2);
  await operator.unlocks('claude');
  const claude = agentOf(t, folder, 'claude');
  await operator.runs(['untrust', 'a'], operator.signIn());
  assert.deepEqual([await listed(claude), (await runs(claude, 'a')).status], [['b'], 'denied']);
  service.process.stop();
  await service.exitCode;
  await start(t, folder, placed);
  const again = agentOf(t, folder, 'claude');
  assert.equal(await listed(again), 'locked');
  await operator.unlocks();
  assert.deepEqual(await listed(again), ['b']);
});
