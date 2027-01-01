/** An agent's end and the service's end, joined in memory. */
import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { describe, it } from 'node:test';

import { systemClock } from '../../../src/cli/clock.ts';
import type { AgentSide } from '../../../src/core/jobs/agent-side.ts';
import { waitingSide } from '../../../src/core/jobs/waiting.ts';
import { openDemo, DEMO_CLIENT } from '../../../src/demo/index.ts';
import { type Connect, createAgentEnd, Quota, serveAgent, turnAway } from '../../../src/link/index.ts';
import type { Limits } from '../../../src/service/index.ts';
import { RUN_LIMITS } from '../../../src/runner/index.ts';
import { type Ask, jobsCases, runJobsCase } from '../../lib/jobs-cases.ts';
import type { JsonObject } from '../../lib/matching.ts';
import { trusted } from '../core/scripts/trusted.ts';
import { about, clockOf, planned, request, setUp as setUpService, settle, started, warrant } from '../service/fakes.ts';
import { inMemory } from './support.ts';

const PLENTY = { pace: { burst: 10_000, perSecond: 10_000 }, callsInProgress: 1_000 };
const nobody = new AbortController().signal;

function setUp({ limits = PLENTY, side, service: more = {} }: { limits?: typeof PLENTY; side?: Partial<AgentSide>; service?: Partial<Limits> } = {}) {
  const service = setUpService({ limits: { minuteMs: 60_000, planMs: 60_000, ...more } });
  const clock = clockOf(service.runtime);
  const quota = new Quota(limits, () => clock.now());
  const state = { isWelcome: true };
  const agent = { ...waitingSide(service.client, clock), ...side };
  const link = inMemory((bytes) => serveAgent(bytes, { quota, isWelcome: () => state.isWelcome }, agent));
  return { ...service, ...link, state, clock, agent: createAgentEnd(link.connect, clock), another: () => createAgentEnd(link.connect, clock) };
}

describe('jobs contract v1, through both ends', () => {
  for (const jobsCase of jobsCases()) {
    it(jobsCase.name, async () => {
      const demo = openDemo();
      const side = waitingSide(demo.forClient(DEMO_CLIENT), systemClock);
      const { connect, wires } = inMemory((bytes) => serveAgent(bytes, { quota: new Quota(PLENTY, () => 0), isWelcome: () => true }, side));
      const agent = createAgentEnd(connect, systemClock);
      const ask: Ask = async (call, input) => JSON.parse(JSON.stringify(await agent[call](input, nobody))) as JsonObject;
      await runJobsCase(jobsCase, ask);
      assert.equal(wires.length, 1, 'one connection is enough');
      agent.close();
      assert.deepEqual(await demo.operator.lock(), { unconfirmed: 0 });
    });
  }
});

describe('a service that is not there', () => {
  for (const reason of ['not_running', 'not_accepted'] as const) {
    it(`every call says ${reason}, and that nothing was done`, async () => {
      const agent = createAgentEnd(() => Promise.resolve({ ok: false, reason }), systemClock);
      for (const call of ['scripts', 'plan', 'run', 'status', 'cancel'] as const) assert.deepEqual(await agent[call]({}, nobody), { status: 'unavailable', reason }, call);
    });
  }

  it('that cannot even be asked, as with a folder open to others, is an answer too', async () => {
    const agent = createAgentEnd(() => Promise.reject(new Error('chmod 700 /home/x')), systemClock);
    for (let count = 0; count < 2; count++) assert.deepEqual(await agent.scripts({}), { status: 'unavailable', reason: 'not_accepted' });
  });

  it('is found again as soon as it is back', async () => {
    const { connect } = setUp();
    let isThere = false;
    const sometimes: Connect = (events) => (isThere ? connect(events) : Promise.resolve({ ok: false, reason: 'not_running' }));
    const agent = createAgentEnd(sometimes, systemClock);
    assert.equal((await agent.scripts({})).status, 'unavailable');
    isThere = true;
    assert.equal((await agent.scripts({})).status, 'ok');
    agent.close();
  });

  it('turns an agent away with the reason', async () => {
    for (const reason of ['too_many', 'version'] as const) {
      const { connect } = inMemory((bytes) => turnAway(bytes, reason));
      assert.deepEqual(await createAgentEnd(connect, systemClock).scripts({}), { status: 'unavailable', reason });
    }
  });

  it('accepts the connection and never says a word: given up after five seconds', async () => {
    const { runtime, clock } = setUp();
    const { connect } = inMemory(() => ({ bytes: () => {}, closed: () => {} }));
    const answer = createAgentEnd(connect, clock).scripts({});
    await settle();
    await runtime.advance(5_000);
    assert.deepEqual(await answer, { status: 'unavailable', reason: 'not_running' });
  });
});

describe('a connection that is lost', () => {
  it('while idle: the next call makes a new one, and finds the job', async () => {
    const { agent, client, wires } = setUp();
    const { plan_id } = planned(client);
    const job = await agent.run({ plan_id });
    wires[0]?.cut();
    await settle();
    assert.ok('job_id' in job);
    assert.deepEqual(await agent.run({ plan_id }), job, 'the same job, not a second one');
    assert.equal(wires.length, 2);
  });

  it('while asked: "unknown" where something may have been done, else "unavailable"', async () => {
    const never = () => new Promise<never>(() => {});
    const { agent, wires } = setUp({ side: { scripts: never, plan: never, run: never, status: never, cancel: never } });
    const lost = { status: 'unavailable', reason: 'not_running' };
    const expected = { scripts: lost, plan: lost, run: { status: 'unknown' }, status: lost, cancel: { status: 'unknown' } };
    for (const call of ['scripts', 'plan', 'run', 'status', 'cancel'] as const) {
      const answer = agent[call]({}, nobody);
      await settle();
      wires.at(-1)?.cut();
      assert.deepEqual(await answer, expected[call], call);
    }
  });

  it('without a sign, as when the service is suspended: given up, and closed', async () => {
    const { agent, runtime, wires, client } = setUp();
    await agent.scripts({});
    const { plan_id } = planned(client);
    wires[0]?.freeze();
    const answer = agent.run({ plan_id });
    await settle();
    await runtime.advance(5_000);
    assert.deepEqual(await answer, { status: 'unknown' });
    assert.equal((await agent.run({ plan_id })).status, 'running');
    assert.equal(wires.length, 2);
  });

  it('calls at the same moment share one new connection', async () => {
    const { agent, wires } = setUp();
    await agent.scripts({});
    wires[0]?.cut();
    await settle();
    await Promise.all(Array.from({ length: 10 }, () => agent.scripts({})));
    assert.equal(wires.length, 2);
  });

  it('is not made any more once the agent is gone', async () => {
    const { agent, runtime, wires } = setUp();
    const opening = agent.scripts({});
    agent.close();
    assert.deepEqual(await opening, { status: 'unavailable', reason: 'not_running' });
    await settle();
    assert.equal(wires.length, 1);
    assert.equal(runtime.waiting, 0, 'no timer is left');
  });
});

describe('waiting for a job', () => {
  it('is one question, and the answer comes when the job ends', async () => {
    const { agent, client, runtime, target, wires } = setUp();
    const job = await agent.run(planned(client));
    assert.ok('job_id' in job);
    const before = wires[0]?.toService.length ?? 0;
    const answer = agent.status({ job_id: job.job_id }, nobody);
    await settle();
    await runtime.advance(5_000);
    target.last.end();
    await settle();
    await runtime.advance(100);
    assert.equal((await answer).status, 'succeeded');
    assert.equal(wires[0]?.toService.length, before + 1);
  });

  it('ends in the service too when nobody waits any more, and the job goes on', async () => {
    const { agent, client, runtime, target } = setUp();
    const job = await agent.run(planned(client));
    assert.ok('job_id' in job);
    const timers = runtime.waiting;
    const waiter = new AbortController();
    const answer = agent.status({ job_id: job.job_id }, waiter.signal);
    await settle();
    waiter.abort();
    await answer;
    await settle();
    assert.equal(runtime.waiting, timers);
    assert.equal(target.last.signal.aborted, false);
    assert.equal((await agent.scripts({})).status, 'ok', 'the connection is still good');
    await agent.status({ job_id: job.job_id }, AbortSignal.abort());
    const patient = new AbortController();
    await agent.status({ job_id: 'x' }, patient.signal);
    assert.equal(getEventListeners(patient.signal, 'abort').length, 0);
  });

  it('brings the largest answer there can be, also 32 at once', async () => {
    const { agent, client, runtime, target, wires } = setUp({ limits: PLENTY });
    // Six bytes for each character on the way.
    const output = '\u001b'.repeat(RUN_LIMITS.maxOutput + 100);
    const errors = '\u001b'.repeat(RUN_LIMITS.maxErrors + 100);
    const jobs = [started(client), started(client)];
    for (const call of target.calls) call.end({ output, errors });
    await settle();
    const answers = Promise.all(Array(16).fill(jobs).flat().map((job) => agent.status(job, nobody)));
    await runtime.advance(100);
    for (const [at, answer] of (await answers).entries()) assert.deepEqual(answer, { status: 'succeeded', exit_code: 0, output, errors, may_still_run: false, ...about(jobs[at % 2] ?? { job_id: '' }) });
    assert.equal(wires.length, 1);
  });

  it('brings the largest answer about a group there can be', async () => {
    const names = Array.from({ length: 200 }, (_, at) => `${'x'.repeat(59)}-${String(at).padStart(3, '0')}`);
    const { agent, operator, runtime, shelf, target } = setUp({ limits: PLENTY, service: { runningJobs: 200, runningInGroups: 200, runningInAll: 200, storedJobs: 200 } });
    shelf.places = names.map((name) => ({ name, hasLogin: true, secrets: 'all' }));
    operator.open('never', [{ ...warrant(), allows: [{ scripts: 'all', mayChange: true, targets: 'all' }] }], 'code');
    for (const alike of [1, 2, 200]) {
      const plan = await agent.plan({ script: 'disk-report', targets: 'all', arguments: { limit: 80 } });
      const group = { group_id: plan.status === 'planned' ? plan.plan_id : assert.fail(plan.status) };
      assert.equal((await agent.run({ plan_id: group.group_id })).status, 'running');
      for (const [at, call] of target.calls.splice(0).entries()) call.end({ exitCode: -at - 1_000_000_000, output: `${at % alike}\u001b`.repeat(8_000), errors: `${at % alike}\u001b`.repeat(4_000) });
      await settle();
      const asked = agent.status(group, nobody);
      await runtime.advance(100);
      const answer = await asked;
      assert.ok(answer.status === 'ended', answer.status);
      assert.deepEqual([answer.servers, answer.results.length, answer.shortened], [200, 200, alike > 1]);
    }
  });

  it('brings the longest explanation of what is wrong', async () => {
    const { agent, shelf } = setUp();
    const words = Array.from({ length: 50 }, (_, at) => `${'w'.repeat(98)}${at + 10}`);
    shelf.scripts = [trusted('disk-report', { args: Array.from({ length: 20 }, (_, at) => ({ name: `a${at}`, kind: 'one-of', words })) })];
    const wrong = Object.fromEntries(Array.from({ length: 20 }, (_, at) => [`a${at}`, 'x']));
    const answer = await agent.plan({ script: 'disk-report', target: 'web-01', arguments: wrong });
    assert.deepEqual(answer.status === 'invalid' && answer.problems.length, 20);
  });

  it('ends when the connection is lost', async () => {
    const { agent, client, runtime, wires } = setUp();
    const job = await agent.run(planned(client));
    assert.ok('job_id' in job);
    const timers = runtime.waiting;
    void agent.status({ job_id: job.job_id }, nobody);
    await settle();
    wires[0]?.cut();
    await settle();
    assert.equal(runtime.waiting, timers);
  });
});

describe('the limits', () => {
  it('count for all connections of one name together', async () => {
    const limits = { pace: { burst: 3, perSecond: 1 }, callsInProgress: 10 };
    const { agent, another, runtime } = setUp({ limits });
    const second = another();
    const statuses = [];
    for (const side of [agent, second, agent, second, agent]) statuses.push((await side.scripts({})).status);
    assert.deepEqual(statuses, ['ok', 'ok', 'ok', 'unavailable', 'unavailable']);
    assert.deepEqual(await agent.scripts({}), { status: 'unavailable', reason: 'too_many' });
    await runtime.advance(1_000);
    assert.equal((await second.scripts({})).status, 'ok');
  });

  it('give a place back when a call ends, was withdrawn, or lost its connection', async () => {
    const limits = { pace: PLENTY.pace, callsInProgress: 1 };
    const { agent, another, client, wires } = setUp({ limits });
    const job = await agent.run(planned(client));
    assert.ok('job_id' in job);
    const waiter = new AbortController();
    void agent.status({ job_id: job.job_id }, waiter.signal);
    await settle();
    const second = another();
    assert.equal((await second.scripts({})).status, 'unavailable');
    waiter.abort();
    await settle();
    assert.equal((await second.scripts({})).status, 'ok');
    void agent.status({ job_id: job.job_id }, nobody);
    await settle();
    wires[0]?.cut();
    await settle();
    assert.equal((await second.scripts({})).status, 'ok');
  });

  it('an input that is too large is refused here, and the connection stays', async () => {
    const { agent, wires } = setUp();
    assert.equal((await agent.plan({ ...request(), target: 'x'.repeat(256 * 1024) })).status, 'invalid');
    assert.equal(wires.length, 0);
    assert.equal((await agent.plan({ ...request(), target: 'x'.repeat(200 * 1024) })).status, 'invalid');
    assert.equal((await agent.plan(request())).status, 'planned');
  });
});

it('a key that was taken away counts no more from the next call on', async () => {
  const { agent, state, client, target } = setUp();
  await agent.scripts({});
  const { plan_id } = planned(client);
  state.isWelcome = false;
  assert.deepEqual(await agent.run({ plan_id }), { status: 'unknown' });
  assert.equal(target.calls.length, 0);
});

it('a bug in the service ends one connection, tells nothing, and touches no other', async () => {
  const { agent, another, wires } = setUp({ side: { plan: () => Promise.reject(new Error('password=hunter2')) } });
  const second = another();
  await second.scripts({});
  assert.deepEqual(await agent.plan(request()), { status: 'unavailable', reason: 'not_running' });
  assert.equal((await second.scripts({})).status, 'ok');
  assert.doesNotMatch(wires.flatMap(({ toCaller }) => toCaller).join(''), /hunter2/);
});

it('an answer that is none is never passed on', async () => {
  const wrong = [{ status: 'granted' }, { status: 'planned' }, { status: 'ok', scripts: [], next: null }, { status: 'succeeded', job_id: 'x', script: 'x', version: 'x', target: 'x' }, {}, { status: 'denied', why: 'x' }, { status: 'unavailable', reason: 'because' }];
  for (const answer of wrong) {
    const { agent } = setUp({ side: { plan: () => Promise.resolve(answer as never), run: () => Promise.resolve(answer as never) } });
    assert.deepEqual(await agent.plan(request()), { status: 'unavailable', reason: 'not_running' }, JSON.stringify(answer));
    assert.deepEqual(await agent.run({ plan_id: 'x' }), { status: 'unknown' }, JSON.stringify(answer));
  }
});
