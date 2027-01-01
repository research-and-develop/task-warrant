/** The calls after a sign-in: checked at both ends, and out of reach for an agent. */
import assert from 'node:assert/strict';
import { it } from 'node:test';

import { systemClock } from '../../../src/cli/clock.ts';
import type { DeskCall, OperatorDesk } from '../../../src/core/operator/desk.ts';
import { deskInputs } from '../../../src/link/desk-words.ts';
import { openDesk, Quota, serveOperator } from '../../../src/link/index.ts';
import { inMemory } from './support.ts';

const CALLS = Object.keys(deskInputs) as DeskCall[];

function served(answer: (call: string, input: unknown) => unknown, burst = 99) {
  const desk = Object.fromEntries(CALLS.map((call) => [call, async (input: unknown) => answer(call, input)])) as unknown as OperatorDesk;
  const quota = new Quota({ pace: { burst, perSecond: 1 }, callsInProgress: 9 }, () => 0);
  return inMemory((bytes) => serveOperator(bytes, { quota, isWelcome: () => true }, { summary: assert.fail, lock: assert.fail, servers: () => assert.fail() }, desk)).connect;
}

const open = async (connect: ReturnType<typeof served>) => {
  const desk = await openDesk(connect, systemClock);
  return typeof desk === 'string' ? assert.fail(desk) : desk;
};

it('an answer comes through as it was given, on one connection', async () => {
  const asked: unknown[] = [];
  const desk = await open(served((call, input) => { asked.push([call, input]); return call === 'sign_in' ? { status: 'paused', until: 'later' } : { status: 'over' }; }));
  assert.deepEqual(await desk.ask('sign_in', { purpose: 'unlock', password: 'ä', code: '1' }), { status: 'paused', until: 'later' });
  assert.deepEqual(await desk.ask('offer', { who: ['a'], minutes: null, only: null, read_only: false, on: null }), { status: 'over' });
  assert.deepEqual(asked, [['sign_in', { purpose: 'unlock', password: 'ä', code: '1' }], ['offer', { who: ['a'], minutes: null, only: null, read_only: false, on: null }]]);
  desk.close();
  assert.deepEqual(await desk.ask('open', {}), { status: 'no_answer' });
});

it('an answer that isn\'t one is none', async () => {
  for (const answer of [{ status: 'signed_in' }, { status: 'open', extra: 1 }, { status: 'something' }, {}]) {
    assert.deepEqual(await (await open(served(() => answer))).ask('open', {}), { status: 'no_answer' }, JSON.stringify(answer));
  }
});

it('too many calls are refused in words of their own', async () => {
  const desk = await open(served(() => ({ status: 'over' }), 1));
  assert.deepEqual([await desk.ask('open', {}), await desk.ask('open', {})], [{ status: 'over' }, { status: 'too_many' }]);
});

it('an input that our commands never send ends the connection and reaches nobody', async () => {
  const wrong: readonly (readonly [DeskCall, unknown])[] = [
    ['sign_in', { purpose: 'everything', password: '', code: '' }], ['sign_in', { purpose: 'unlock', password: 'x'.repeat(1_025), code: '' }], ['sign_in', { purpose: 'unlock', password: 'x' }],
    ['offer', { who: 'everybody', minutes: 5 }], ['offer', { who: ['../x'], minutes: 5 }], ['offer', { who: [], minutes: 0 }], ['offer', { who: [], minutes: 1.5 }], ['offer', { who: [], minutes: 5_256_001 }],
    ['offer', { who: Array(101).fill('a'), minutes: 5 }], ['offer', { who: 'last' }], ['open', { agents: ['a'] }], ['password', {}],
  ];
  let asked = 0;
  for (const [call, input] of wrong) {
    const desk = await open(served(() => { asked += 1; return {}; }));
    assert.deepEqual(await desk.ask(call, input as never), { status: 'no_answer' }, JSON.stringify([call, input]).slice(0, 80));
  }
  assert.equal(asked, 0);
});
