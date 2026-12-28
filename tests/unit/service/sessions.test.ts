import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { createService, DEFAULT_LIMITS, MemoryJournal } from '../../../src/service/index.ts';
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
    operator.open('never', [warrant()]);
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
    operator.open('never', [warrant()]);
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
    assert.deepEqual(client.run(plan), { status: 'unavailable' }, 'not recorded, so not started');
    assert.equal(target.calls.length, 1);
    void operator.lock();
    assert.equal(client.status(job).status, 'locked');
    assert.equal(target.last.signal.aborted, true);
    assert.ok(operator.view().unrecorded >= 2);
    assert.throws(() => operator.open('never', [warrant()]), /stays locked/);
    assert.equal(client.operations({}).status, 'locked');
  });
});

describe('the end', () => {
  it('of a session stops its job and locks', async () => {
    const { client, operator, target, runtime } = setUp();
    operator.open(START + 50, [warrant()]);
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
    operator.open('never', [warrant('agent-01', START + 50)]);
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

  it('may be far away or never, without a timer that waits for it', async () => {
    for (const end of [START + DAYS_30, 'never'] as const) {
      const { client, operator, target, runtime } = setUp();
      operator.open(end, [warrant('agent-01', end)]);
      assert.equal(runtime.waiting, 0);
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
    for (const end of [START, START - 1, Number.NaN, undefined, null] as unknown as End[]) assert.throws(() => operator.open(end, []), /needs an end/);
    assert.equal(client.operations({}).status, 'ok', 'the open session is untouched');
  });

  it('is not undone by a clock that goes back', async () => {
    const { client, operator, runtime } = setUp();
    operator.open(START + 50, [warrant()]);
    await runtime.advance(50);
    assert.equal(client.operations({}).status, 'locked');
    runtime.time = START;
    assert.equal(client.operations({}).status, 'locked');
    operator.open('never', [warrant('agent-01', START + 60)]);
    await runtime.advance(60);
    assert.deepEqual(client.plan(request()), { status: 'denied' });
    runtime.time = START;
    assert.deepEqual(client.plan(request()), { status: 'denied' }, 'an ended warrant stays ended');
    const time = [5, 3, Number.NaN, 7];
    const clock = steadyClock(() => time.shift() ?? 0);
    assert.deepEqual([clock(), clock(), clock(), clock()], [5, 5, Number.NaN, 7]);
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
    operator.open('never', [mine]);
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
  service.operator.open('never', [warrant()]);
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
