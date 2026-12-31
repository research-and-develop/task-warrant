import assert from 'node:assert/strict';
import { it } from 'node:test';

import { createBroker } from '../../../src/broker/broker.ts';
import type { Runner } from '../../../src/broker/runner.ts';
import { decide, type Permit } from '../../../src/core/policy/decide.ts';
import { GOOD_RUN, PLACES, request, SCRIPTS, warrant } from '../service/fakes.ts';

const NOW = 1_000;
const signal = new AbortController().signal;

function permit(): Permit {
  const decision = decide(request(), { now: NOW, session: { state: 'open', end: 2_000 }, client: 'agent-01', environment: 'test', warrants: [warrant()], scripts: SCRIPTS, places: PLACES });
  assert.ok(decision.allowed);
  return decision.permit;
}

function counting(run: Runner['run'] = () => Promise.resolve(GOOD_RUN)) {
  const calls: unknown[] = [];
  const runner: Runner = {
    run: (call, stop) => {
      calls.push(call);
      return run(call, stop);
    },
  };
  return { runner, calls };
}

it('runs the version that was decided, with the checked values, and says how it ended', async () => {
  const { runner, calls } = counting();
  assert.deepEqual(await createBroker(runner, () => NOW).execute(permit(), signal), { ok: true, run: GOOD_RUN });
  assert.deepEqual(calls, [{ script: SCRIPTS[0], target: 'web-01', args: { limit: 80 } }]);
});

it('runs nothing without a permit that is still good', async () => {
  const { runner, calls } = counting();
  const refused = { ok: false, problem: 'not-permitted' };
  const real = permit();
  for (const fake of [{ ...real }, structuredClone(real), request(), null, undefined, true]) {
    assert.deepEqual(await createBroker(runner, () => NOW).execute(fake, signal), refused);
  }
  for (const late of [2_000, 2_001, Number.NaN]) assert.deepEqual(await createBroker(runner, () => late).execute(real, signal), refused);
  assert.deepEqual(await createBroker(runner, () => NOW).execute(real, AbortSignal.abort()), refused);
  assert.equal(calls.length, 0);
});

it('takes a permit once, also while the first call still runs', async () => {
  const { runner, calls } = counting();
  const broker = createBroker(runner, () => NOW);
  const once = permit();
  const outcomes = await Promise.all([broker.execute(once, signal), broker.execute(once, signal)]);
  assert.deepEqual(outcomes.map(({ ok }) => ok), [true, false]);
  assert.equal(calls.length, 1);
});

it('turns every error of a runner into one word, without its text', async () => {
  const secret = new Error('password synthetic-1 refused');
  const failing: Runner['run'][] = [
    () => Promise.reject(secret),
    () => {
      throw secret;
    },
  ];
  for (const run of failing) assert.deepEqual(await createBroker(counting(run).runner, () => NOW).execute(permit(), signal), { ok: false, problem: 'runner-failed' });
});
