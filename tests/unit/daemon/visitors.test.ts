/** Who may be connected, and how often. */
import assert from 'node:assert/strict';
import { it } from 'node:test';

import type { AgentSide } from '../../../src/core/jobs/agent-side.ts';
import type { Desk } from '../../../src/daemon/desk.ts';
import { CONNECTIONS, Visitors } from '../../../src/daemon/visitors.ts';
import { FORMAT } from '../../../src/link/index.ts';
import { identityOf, OPERATOR } from '../../../src/local/index.ts';
import { settle } from '../service/fakes.ts';

function setUp() {
  const asked: string[] = [];
  const signals: AbortSignal[] = [];
  const agentSide = (client: string) => ({ scripts: () => { asked.push(client); return Promise.resolve({ status: 'locked' }); }, status: (_: unknown, signal: AbortSignal) => { signals.push(signal); return new Promise(() => {}); } }) as unknown as AgentSide;
  const operator = { summary: assert.fail, servers: () => assert.fail(), lock: () => { asked.push('lock'); return Promise.resolve({ status: 'locked', unconfirmed: 0 } as const); } };
  const desks: { isSignedIn: boolean; closed(): void; isClosed: boolean }[] = [];
  const desk = () => {
    const made = { isSignedIn: false, isClosed: false, closed() { made.isClosed = true; } };
    desks.push(made);
    return made as unknown as Desk;
  };
  const visitors = new Visitors({ agentSide, operator, desk, now: () => 0 });
  const come = (identity: string) => {
    const seen = { text: '', closed: false };
    const events = visitors.admit({
      identity,
      isCurrent: () => true,
      channel: { write: (bytes) => { seen.text += Buffer.from(bytes).toString(); return Promise.resolve(); }, close: () => { seen.closed = true; } },
    });
    const say = async (value: object) => { events.bytes(Buffer.from(`${JSON.stringify(value)}\n`)); await settle(); };
    return { seen, say, leave: () => { events.closed(); } };
  };
  return { visitors, asked, signals, come, desks };
}

const [a, b] = [identityOf('a'), identityOf('b')];
const TURNED_AWAY = { text: '{"refused":"too_many"}\n', closed: true };

it('each agent speaks for itself, and one that calls itself operator is still an agent', async () => {
  const { asked, come } = setUp();
  for (const identity of [a, b, identityOf(OPERATOR)]) {
    const { say, seen } = come(identity);
    await say({ format: FORMAT });
    await say({ id: 1, call: 'scripts', input: {} });
    await say({ id: 2, call: 'lock', input: {} });
    assert.equal(seen.closed, true);
  }
  assert.deepEqual(asked, ['a', 'b', 'operator']);
});

it('an agent has so many connections, and one more once another has gone; others are not affected', () => {
  const { visitors, come } = setUp();
  const all = Array.from({ length: CONNECTIONS.perAgent }, () => come(a));
  assert.deepEqual(come(a).seen, TURNED_AWAY);
  assert.equal(come(b).seen.closed, false);
  assert.equal(visitors.agents, 2);
  all[0]?.leave();
  all[0]?.leave();
  assert.equal(come(a).seen.closed, false);
  assert.deepEqual(come(a).seen, TURNED_AWAY);
});

it('all agents together have so many, and the operator still gets in', async () => {
  const { asked, come } = setUp();
  for (let count = 0; count < CONNECTIONS.agents; count++) assert.equal(come(identityOf(`agent-${count % 20}`)).seen.closed, false);
  assert.deepEqual(come(a).seen, TURNED_AWAY);
  await come(OPERATOR).say({ id: 1, call: 'lock', input: {} });
  assert.deepEqual(asked, ['lock']);
});

it('the operator is never turned away: the oldest of the operator\'s own goes', () => {
  const { visitors, come } = setUp();
  const all = Array.from({ length: CONNECTIONS.operator + 2 }, () => come(OPERATOR));
  assert.deepEqual(all.map(({ seen }) => seen.closed), [true, true, ...Array<boolean>(CONNECTIONS.operator).fill(false)]);
  assert.equal(visitors.agents, 0, 'the operator is no agent');
});

it('whoever is signed in is not the one who goes, and the desk hears when its connection ends', () => {
  const { come, desks } = setUp();
  const all = Array.from({ length: CONNECTIONS.operator }, () => come(OPERATOR));
  if (desks[0] !== undefined) desks[0].isSignedIn = true;
  const more = [come(OPERATOR), come(OPERATOR)];
  assert.deepEqual([...all, ...more].map(({ seen }) => seen.closed), [false, true, true, ...Array<boolean>(CONNECTIONS.operator - 1).fill(false)]);
  all[0]?.leave();
  assert.deepEqual(desks.map(({ isClosed }) => isClosed).slice(0, 2), [true, false]);
});

it('who comes back has not got a new quota', async () => {
  const { asked, come } = setUp();
  for (let count = 0; count < 60; count++) {
    const { say, leave } = come(a);
    await say({ format: FORMAT });
    await say({ id: 1, call: 'scripts', input: {} });
    leave();
  }
  assert.equal(asked.length, 50);
});

it('nobody waits any more for who has left', async () => {
  const { signals, come } = setUp();
  const { say, leave } = come(a);
  await say({ format: FORMAT });
  await say({ id: 1, call: 'status', input: {} });
  assert.deepEqual(signals.map(({ aborted }) => aborted), [false]);
  leave();
  assert.deepEqual(signals.map(({ aborted }) => aborted), [true]);
});

it('nobody is counted after they have left', () => {
  const { visitors, come } = setUp();
  const [first, second, third] = [come(a), come(a), come(b)];
  assert.equal(visitors.agents, 2);
  first.leave();
  third.leave();
  assert.equal(visitors.agents, 1);
  second.leave();
  assert.equal(visitors.agents, 0);
});
