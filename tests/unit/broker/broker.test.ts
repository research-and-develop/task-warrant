import assert from 'node:assert/strict';
import { it } from 'node:test';

import type { Adapter } from '../../../src/broker/adapter.ts';
import { createBroker } from '../../../src/broker/broker.ts';
import { diskUsage } from '../../../src/core/operations/disk-usage.ts';
import { decide, type Permit } from '../../../src/core/policy/decide.ts';
import { GOOD_ANSWER, request, warrant } from '../service/fakes.ts';

const NOW = 1_000;
const signal = new AbortController().signal;

function permit(): Permit {
  const decision = decide(request(), { now: NOW, session: { state: 'open', end: 2_000 }, client: 'agent-01', environment: 'test', warrants: [warrant()], operations: [diskUsage] });
  assert.ok(decision.allowed);
  return decision.permit;
}

function counting(run: Adapter['run'] = () => Promise.resolve(GOOD_ANSWER)) {
  const calls: unknown[] = [];
  const adapter: Adapter = {
    operation: diskUsage,
    run: (call, stop) => {
      calls.push(call);
      return run(call, stop);
    },
  };
  return { adapter, calls };
}

it('calls the adapter with the checked values and returns the checked answer', async () => {
  const { adapter, calls } = counting();
  assert.deepEqual(await createBroker([adapter], () => NOW).execute(permit(), signal), { ok: true, result: GOOD_ANSWER });
  assert.deepEqual(calls, [{ target: 'web-01', arguments: { mount: '/' } }]);
});

it('never calls the adapter without a permit that is still good', async () => {
  const { adapter, calls } = counting();
  const refused = { ok: false, problem: 'not-permitted' };
  const real = permit();
  for (const fake of [{ ...real }, structuredClone(real), request(), null, undefined, true]) {
    assert.deepEqual(await createBroker([adapter], () => NOW).execute(fake, signal), refused);
  }
  for (const late of [2_000, 2_001, Number.NaN]) assert.deepEqual(await createBroker([adapter], () => late).execute(real, signal), refused);
  assert.deepEqual(await createBroker([adapter], () => NOW).execute(real, AbortSignal.abort()), refused);
  assert.deepEqual(await createBroker([], () => NOW).execute(real, signal), { ok: false, problem: 'no-adapter' });
  assert.equal(calls.length, 0);
});

it('takes a permit once, also while the first call still runs', async () => {
  const { adapter, calls } = counting();
  const broker = createBroker([adapter], () => NOW);
  const once = permit();
  const outcomes = await Promise.all([broker.execute(once, signal), broker.execute(once, signal)]);
  assert.deepEqual(outcomes.map(({ ok }) => ok), [true, false]);
  assert.equal(calls.length, 1);
});

it('turns every failure of an adapter into one word, without its text', async () => {
  const secret = new Error('password synthetic-1 refused');
  const failing: Adapter['run'][] = [
    () => Promise.reject(secret),
    () => {
      throw secret;
    },
  ];
  for (const run of failing) assert.deepEqual(await createBroker([counting(run).adapter], () => NOW).execute(permit(), signal), { ok: false, problem: 'adapter-failed' });
  for (const answer of [undefined, 'synthetic-1', { ...GOOD_ANSWER, note: 'synthetic-1' }, { ...GOOD_ANSWER, mount: '/etc' }]) {
    const outcome = await createBroker([counting(() => Promise.resolve(answer)).adapter], () => NOW).execute(permit(), signal);
    assert.deepEqual(outcome, { ok: false, problem: 'answer-refused' });
  }
});

it('refuses two adapters for one operation', () => {
  assert.throws(() => createBroker([counting().adapter, counting().adapter], () => NOW), /same operation/);
});
