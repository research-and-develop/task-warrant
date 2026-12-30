import assert from 'node:assert/strict';
import { it } from 'node:test';

import { follow, type Notice } from '../../../src/notices/index.ts';

const notice = (n: number): Notice => ({ at: String(n), kind: 'service_killed', important: true });

/** `news`: what each look finds. It is over after the last one. */
async function run(news: readonly (readonly number[])[], tell: (n: string) => Promise<void> | void) {
  const [left, waits] = [[...news], [] as number[]];
  let looks = 0;
  await follow({
    next: () => { looks += 1; return (left.shift() ?? []).map(notice); },
    tell: async ({ at }) => tell(at),
    clock: { now: () => 0, after: (ms, done) => { waits.push(ms); setImmediate(done); return () => {}; } },
    isOver: () => waits.length >= 5,
  });
  return { looks, waits };
}

it('tells one after the other, and looks every two seconds', async () => {
  const told: string[] = [];
  const { looks, waits } = await run([[1, 2], [], [3]], (n) => void told.push(n));
  assert.deepEqual([told, looks, waits], [['1', '2', '3'], 5, Array(5).fill(2_000)]);
});

it('a channel that takes its time is waited for', async () => {
  const log: string[] = [];
  await run([[1, 2]], async (n) => {
    log.push(`begins ${n}`);
    await new Promise((resolve) => void setTimeout(resolve, 5));
    log.push(`has ${n}`);
  });
  assert.deepEqual(log, ['begins 1', 'has 1', 'begins 2', 'has 2']);
});

it('one that fails gets the same notice again, in order, and nothing is looked at meanwhile', async () => {
  const told: string[] = [];
  let failures = 2;
  const { looks } = await run([[1, 2, 3], [4]], (n) => {
    if (n === '2' && failures-- > 0) throw new Error('offline');
    told.push(n);
  });
  assert.deepEqual([told, looks], [['1', '2', '3', '4'], 3]);
});

it('ends when nobody is there, also in the middle', async () => {
  const told: string[] = [];
  await follow({ next: () => [notice(1), notice(2)], tell: async ({ at }) => void told.push(at), clock: { now: () => 0, after: () => assert.fail('it waits') }, isOver: () => told.length > 0 });
  assert.deepEqual(told, ['1']);
});
