import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { createService, DEFAULT_LIMITS, type Journal, MemoryJournal, systemRuntime } from '../../../src/service/index.ts';
import { diskUsage } from '../../../src/core/operations/disk-usage.ts';
import type { End } from '../../../src/core/policy/end.ts';
import { checkLimits } from '../../../src/service/limits.ts';
import { steadyClock } from '../../../src/service/steady-clock.ts';
import { FakeRuntime, LIMITS, planned, request, setUp, settle, START, started, warrant } from './fakes.ts';

const DAYS_30 = 30 * 24 * 3_600_000;

describe('a lock', () => {
  it('works at once, with a target that never answers', async () => {
    const { client, operator, target, runtime } = setUp();
    const job = started(client);
    const report = operator.lock();
    assert.deepEqual([client.status(job), client.cancel(job), client.plan(request()), client.operations({})], Array(4).fill({ status: 'locked' }));
    assert.equal(target.last.signal.aborted, true);
    assert.equal(operator.view().session.state, 'locked');
    await runtime.advance(20);
    assert.deepEqual(await report, { unconfirmed: 1 });
  });

  it('before finish: the result is dropped. After finish: it is out of reach', async () => {
    for (const lockFirst of [true, false]) {
      const { client, operator, target } = setUp();
      const job = started(client);
      const locking = lockFirst ? operator.lock() : null;
      target.last.answer();
      await settle();
      assert.deepEqual(await (locking ?? operator.lock()), { unconfirmed: 0 });
      assert.deepEqual(client.status(job), { status: 'locked' });
      assert.equal(operator.view().jobs[0]?.status, lockFirst ? 'cancelled' : 'succeeded');
    }
  });

  it('takes back plans and jobs for good', async () => {
    const { client, operator, target } = setUp();
    const plan = planned(client);
    const job = started(client);
    target.last.answer();
    await settle();
    await operator.lock();
    operator.open('never', [warrant()], 'code');
    assert.deepEqual([client.run(plan), client.status(job)], [{ status: 'not_found' }, { status: 'not_found' }]);
    assert.equal(target.calls.length, 1);
    assert.equal(operator.view().jobs.length, 1);
  });

  it('stops the targets before it writes to the journal', () => {
    const order: string[] = [];
    const { client, operator, target } = setUp({ record: ({ type }) => void order.push(type) });
    started(client);
    target.last.signal.addEventListener('abort', () => void order.push('stopped'));
    void operator.lock();
    assert.deepEqual(order.slice(-2), ['stopped', 'session-closed']);
  });

  it('happens by itself when the next session opens', () => {
    const { client, operator, target, entries } = setUp();
    const job = started(client);
    operator.open('never', [warrant()], 'code');
    assert.equal(target.last.signal.aborted, true);
    assert.deepEqual(client.status(job), { status: 'not_found' });
    assert.deepEqual(entries.map(({ type }) => type).filter((type) => type.startsWith('session')), ['session-opened', 'session-closed', 'session-opened']);
  });

  it('works without a journal, and the loss is counted', async () => {
    let broken = false;
    const { client, operator, target } = setUp({
      record: () => {
        if (broken) throw new Error('disk full');
      },
    });
    const [job, plan] = [started(client), planned(client)];
    broken = true;
    assert.deepEqual(client.run(plan), { status: 'unavailable', reason: 'not_recorded' }, 'not recorded, so not started');
    assert.equal(target.calls.length, 1);
    void operator.lock();
    assert.equal(client.status(job).status, 'locked');
    assert.equal(target.last.signal.aborted, true);
    assert.ok(operator.view().unrecorded >= 2);
    assert.equal(operator.open('never', [warrant()], 'code'), false);
    assert.equal(client.operations({}).status, 'locked');
  });
});

describe('a target that ignores being stopped', () => {
  const stuck = async () => {
    const all = setUp();
    all.operator.open(START + 50, [warrant()], 'code');
    started(all.client);
    return all;
  };

  it('is in the report of every lock until it returns, whoever closed its session', async () => {
    const again = await stuck();
    const first = again.operator.lock();
    const second = again.operator.lock();
    await again.runtime.advance(20);
    assert.deepEqual([await first, await second], [{ unconfirmed: 1 }, { unconfirmed: 1 }], 'locked twice');

    const ended = await stuck();
    await ended.runtime.advance(50);
    assert.equal(ended.client.operations({}).status, 'locked');
    const late = ended.operator.lock();
    await ended.runtime.advance(20);
    assert.deepEqual(await late, { unconfirmed: 1 }, 'the end came first');

    const replaced = await stuck();
    replaced.operator.open('never', [warrant()], 'code');
    await replaced.runtime.advance(20);
    assert.deepEqual(await replaced.operator.lock(), { unconfirmed: 1 }, 'another session came first');
    replaced.target.last.answer();
    await settle();
    assert.deepEqual(await replaced.operator.lock(), { unconfirmed: 0 });
  });

  it('keeps its place among the running ones, also in the next session', async () => {
    const { client, operator, target, other } = setUp();
    started(client);
    started(client);
    operator.open('never', [warrant(), warrant('agent-02')], 'code');
    assert.deepEqual(client.run(planned(client)), { status: 'busy' });
    assert.equal(other.run(planned(other)).status, 'running', 'only for its own client');
    target.calls[0]?.answer();
    await settle();
    assert.equal(client.run(planned(client)).status, 'running');
  });

  it('stays in the view of the operator, however many jobs follow', async () => {
    const { client, operator, target } = setUp({ limits: { history: 2 } });
    const job = started(client);
    client.cancel(job);
    for (let count = 0; count < 4; count += 1) {
      started(client);
      target.last.answer();
      await settle();
    }
    assert.equal(operator.view().jobs[0]?.job, job.job_id);
    assert.equal(operator.view().jobs.length, 2);
  });
});

it('a session that ended by itself is not recorded as locked, also when only a lock notices', async () => {
  for (const close of ['lock', 'open'] as const) {
    const { operator, runtime, entries } = setUp();
    operator.open(runtime.now() + 50, [warrant()], 'code');
    // The clock was set, so no timer is due yet.
    runtime.time += 60;
    if (close === 'lock') await operator.lock();
    else operator.open('never', [warrant()], 'code');
    const whys = entries.flatMap((entry) => (entry.type === 'session-closed' ? [entry.why] : []));
    assert.deepEqual(whys, ['locked', 'ended'], close);
  }
});

it('a session ends on time although nobody asks: its jobs stop, and the record has the right moment', async () => {
  const { operator, client, runtime, entries, target } = setUp({ limits: { jobMs: 1_000 } });
  const before = runtime.waiting;
  const end = runtime.now() + 150_050;
  operator.open(end, [warrant()], 'code');
  await runtime.advance(150_000);
  started(client);
  await settle();
  assert.equal(target.calls.length, 1);
  await runtime.advance(49);
  assert.equal(entries.at(-1)?.type, 'job-started');
  await runtime.advance(1);
  const closed = entries.findLast(({ type }) => type === 'session-closed');
  assert.deepEqual([closed?.type === 'session-closed' && closed.why, closed?.at], ['ended', end]);
  assert.equal(target.calls[0]?.signal.aborted, true);
  await runtime.advance(100);
  assert.equal(runtime.waiting, before, 'no timer is left');
});

it('a clock that jumped ahead ends a session within a minute, and one without an end or that was locked leaves no timer', async () => {
  const { operator, runtime, entries } = setUp();
  const before = runtime.waiting;
  operator.open(runtime.now() + 3_600_000, [warrant()], 'code');
  runtime.time += 3_600_000;
  await runtime.advance(60_000);
  assert.equal(entries.at(-1)?.type, 'session-closed');
  operator.open(runtime.now() + 3_600_000, [warrant()], 'code');
  await operator.lock();
  operator.open('never', [warrant()], 'code');
  assert.equal(runtime.waiting, before);
});

it('a lock that comes while a job is being recorded: it does not start', async () => {
  const types: string[] = [];
  const { client, operator, target } = setUp({
    record: ({ type }) => {
      types.push(type);
      if (type === 'job-started') void operator.lock();
    },
  });
  assert.deepEqual(client.run(planned(client)), { status: 'locked' });
  assert.equal(target.calls.length, 0);
  assert.deepEqual(types.slice(-3), ['job-started', 'session-closed', 'job-ended'], 'the journal does not leave it open');
  assert.deepEqual(await operator.lock(), { unconfirmed: 0 });
});

it('a journal that answers later is refused by the compiler: nobody would see it fail', () => {
  // @ts-expect-error: a promise can still fail after the job has started
  const later: Journal = { record: async () => {} };
  assert.ok(later);
});

it('the clock follows the wall, never goes back, and goes on when the wall is set back', () => {
  const moments = [[5, 0], [3, 0], [3, 2], [Number.NaN, 3], [50, 4], [50.9, 4], [1, 4.5], [1, Number.NaN], [1, 3]] as const;
  let index = 0;
  const clock = steadyClock(() => moments[index]?.[0] ?? 0, () => moments[index]?.[1] ?? 0);
  assert.deepEqual(moments.map((_, at) => { index = at; return clock(); }), [5, 5, 7, Number.NaN, 50, 50, 51, Number.NaN, 51]);
  const before = performance.now();
  const elapsed = systemRuntime.elapsed();
  assert.ok(before <= elapsed && elapsed <= performance.now(), 'the real one counts the time that passes');
});

describe('the end', () => {
  it('of a session stops its job and locks', async () => {
    const { client, operator, target, runtime } = setUp();
    operator.open(START + 50, [warrant()], 'code');
    const job = started(client);
    await runtime.advance(49);
    assert.equal(client.status(job).status, 'running');
    await runtime.advance(1);
    assert.equal(target.last.signal.aborted, true);
    assert.deepEqual(client.status(job), { status: 'locked' });
    target.last.answer();
    await settle();
    assert.equal(operator.view().jobs[0]?.status, 'cancelled');
  });

  it('of a warrant cancels the job and denies the plan, while the session goes on', async () => {
    const { client, operator, target, runtime } = setUp();
    operator.open('never', [warrant('agent-01', START + 50)], 'code');
    const [job, plan] = [started(client), planned(client)];
    await runtime.advance(49);
    const answer = client.plan(request());
    assert.equal(answer.status === 'planned' && answer.expires_at, new Date(START + 50).toISOString());
    await runtime.advance(1);
    assert.equal(client.status(job).status, 'cancelling');
    target.last.answer();
    await settle();
    assert.equal(client.status(job).status, 'cancelled');
    assert.equal(client.run(plan).status, 'not_found');
    assert.deepEqual(client.plan(request()), { status: 'denied' });
    assert.deepEqual(client.operations({}), { status: 'ok', operations: [] });
  });

  it('may be far away or never, without a timer that waits for it: one looks every minute', async () => {
    for (const end of [START + DAYS_30, 'never'] as const) {
      const { client, operator, target, runtime } = setUp();
      operator.open(end, [warrant('agent-01', end)], 'code');
      assert.deepEqual([runtime.waiting, runtime.isDueWithin(60_000)], end === 'never' ? [0, false] : [1, true]);
      await runtime.advance(DAYS_30 - 1);
      const job = started(client);
      target.last.answer();
      await settle();
      assert.equal(client.status(job).status, 'succeeded');
      await runtime.advance(1);
      assert.equal(client.status(job).status, end === 'never' ? 'succeeded' : 'locked');
    }
  });

  it('must be given and lie ahead', () => {
    const { operator, client } = setUp();
    for (const end of [START, START - 1, Number.NaN, undefined, null] as unknown as End[]) assert.throws(() => operator.open(end, [], 'code'), /needs an end/);
    assert.equal(client.operations({}).status, 'ok', 'the open session is untouched');
  });

  it('is not undone by a clock that goes back', async () => {
    const { client, operator, runtime } = setUp();
    operator.open(START + 50, [warrant()], 'code');
    await runtime.advance(50);
    assert.equal(client.operations({}).status, 'locked');
    runtime.time = START;
    assert.equal(client.operations({}).status, 'locked');
    operator.open('never', [warrant('agent-01', START + 60)], 'code');
    await runtime.advance(60);
    assert.deepEqual(client.plan(request()), { status: 'denied' });
    runtime.time = START;
    assert.deepEqual(client.plan(request()), { status: 'denied' }, 'an ended warrant stays ended');
  });

  it('is not put off by a clock that is set back: time that passes counts', async () => {
    const { client, operator, runtime } = setUp();
    operator.open(START + 100, [warrant()], 'code');
    runtime.time -= 1_000;
    await runtime.advance(99);
    assert.equal(client.operations({}).status, 'ok');
    await runtime.advance(1);
    assert.equal(client.operations({}).status, 'locked');
  });
});

describe('a client', () => {
  it("can't see, run or cancel what belongs to another", () => {
    const { client, other, target } = setUp();
    const [plan, job] = [planned(client), started(client)];
    assert.deepEqual([other.run(plan), other.status(job), other.cancel(job)], Array(3).fill({ status: 'not_found' }));
    assert.equal(target.last.signal.aborted, false);
    assert.equal(target.calls.length, 1);
  });

  it('that is refused never reaches a target', async () => {
    const { client, operator, target } = setUp();
    const plans = [request('db-01'), request('web-01', '/etc'), { ...request(), operation: 'host.reboot' }, { ...request(), force: true }, null];
    assert.deepEqual(plans.map((input) => client.plan(input).status), ['denied', 'denied', 'denied', 'invalid', 'invalid']);
    const plan = planned(client);
    assert.deepEqual([client.run({ ...plan, force: true }).status, client.run({ plan_id: 'x' }).status], ['invalid', 'not_found']);
    await operator.lock();
    assert.equal(client.run(plan).status, 'locked');
    assert.equal(target.calls.length, 0);
  });

  it('without a warrant gets nothing', () => {
    const { service, target } = setUp();
    const stranger = service.forClient('agent-03');
    assert.deepEqual([stranger.operations({}), stranger.plan(request())], [{ status: 'ok', operations: [] }, { status: 'denied' }]);
    assert.equal(target.calls.length, 0);
  });

  it('holds no way to the operator side and can not change a warrant', () => {
    const { client, operator } = setUp();
    const names = new Set([...Object.keys(client), ...Object.getOwnPropertyNames(Object.getPrototypeOf(client))]);
    assert.deepEqual([...names].sort(), ['cancel', 'constructor', 'operations', 'plan', 'run', 'status']);
    const mine = { ...warrant(), allows: [{ operation: 'host.disk_usage', targets: ['web-01'], arguments: { mount: ['/'] } }] };
    operator.open('never', [mine], 'code');
    mine.allows[0]?.targets.push('web-02');
    const listed = client.operations({});
    assert.ok(listed.status === 'ok');
    Object.assign(listed.operations[0]?.targets ?? [], { 0: 'web-02' });
    assert.deepEqual(client.plan(request('web-02')), { status: 'denied' });
  });

  it('leaves a trace with the reason, but never with what it sent', () => {
    const { client, entries } = setUp();
    client.plan(request('db-01'));
    client.plan({ ...request(), 'synthetic-1': 1 });
    client.status({ job_id: 'synthetic-2' });
    const refused = entries.filter((entry) => entry.type === 'refused').map(({ call, reason, target }) => [call, reason, target]);
    assert.deepEqual(refused, [['plan', 'target-not-covered', 'db-01'], ['plan', 'malformed-request', undefined], ['status', 'not-found', undefined]]);
    assert.doesNotMatch(JSON.stringify(entries), /synthetic/);
  });
});

it('limits that would break a rule are refused', () => {
  for (const wrong of [{ jobMs: 0 }, { jobMs: 2 ** 31 }, { cleanupMs: Number.NaN }, { runningJobs: 1.5 }, { storedJobs: 3, runningJobs: 4 }]) {
    assert.throws(() => checkLimits({ ...DEFAULT_LIMITS, ...wrong }), RangeError);
  }
});

it('a service refuses limits and operations it can not keep apart', () => {
  const parts = { environment: 'test', operations: [diskUsage], broker: { execute: () => Promise.reject(new Error('synthetic-1')) }, journal: new MemoryJournal(9), runtime: new FakeRuntime(), limits: LIMITS };
  assert.throws(() => createService({ ...parts, limits: { ...LIMITS, jobMs: 2 ** 31 } }), RangeError);
  assert.throws(() => createService({ ...parts, operations: [diskUsage, diskUsage] }), /same name/);
});

it('a broker that breaks its promise fails the job', async () => {
  const service = createService({ environment: 'test', operations: [diskUsage], broker: { execute: () => Promise.reject(new Error('synthetic-1')) }, journal: new MemoryJournal(9), runtime: new FakeRuntime(), limits: LIMITS });
  service.operator.open('never', [warrant()], 'code');
  const client = service.forClient('agent-01');
  const job = started(client);
  await settle();
  assert.equal(client.status(job).status, 'failed');
  assert.equal(service.operator.view().jobs[0]?.problem, 'broker-failed');
});

it('the operator sees the last jobs, not all there ever were', async () => {
  const { client, operator, target } = setUp({ limits: { history: 2 } });
  const ids: string[] = [];
  for (let count = 0; count < 3; count += 1) {
    ids.push(started(client).job_id);
    target.last.answer();
    await settle();
  }
  assert.deepEqual(operator.view().jobs.map(({ job }) => job), ids.slice(1));
});

it('the journal in memory forgets the oldest', () => {
  const journal = new MemoryJournal(2);
  for (const at of [1, 2, 3]) journal.record({ at, type: 'session-closed', why: 'locked' });
  assert.deepEqual(journal.entries().map(({ at }) => at), [2, 3]);
});
