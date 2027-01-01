import assert from 'node:assert/strict';
import { it } from 'node:test';

import { EndWatch } from '../../../src/daemon/end-watch.ts';
import { dayAfter } from '../../../src/kit/time/index.ts';

function watching(ends: Readonly<Record<string, string | null>>) {
  const at = { day: '2027-06-01', isOpen: true };
  const told: string[] = [];
  const minutes: (() => void)[] = [];
  const watch = new EndWatch({
    vault: { get isOpen() { return at.isOpen; }, servers: [{ name: 'web-01', login: null, secrets: Object.keys(ends), ends }, { name: 'web-02', login: null, secrets: [], ends: {} }] },
    today: () => at.day,
    record: (event) => { if (event.type === 'secret-ending') told.push(`${event.secret} ${event.days} ${event.servers.join()}`); return true; },
    after: (_ms, run) => { minutes.push(run); return () => { minutes.length = 0; }; },
  });
  watch.start();
  const to = (day: string) => { at.day = day; minutes.shift()?.(); return told.splice(0); };
  return { at, to, watch, minutes };
}

it('tells each mark once in a session of months', () => {
  const { to } = watching({ DB: '2027-06-30', KEY: 'never', OLD: null });
  const all: string[] = [];
  for (let day = 0; day < 90; day++) for (let again = 0; again < 2; again++) all.push(...to(dayAfter('2027-06-01', day) ?? ''));
  assert.deepEqual(all, ['DB 14 web-01', 'DB 3 web-01', 'DB 0 web-01']);
});

it('tells late what came while the computer slept, and nothing twice on a journey to the west', () => {
  const { to } = watching({ DB: '2027-06-30', API: '2027-06-20' });
  assert.deepEqual(to('2027-06-28'), ['API -8 web-01', 'DB 2 web-01']);
  assert.deepEqual([to('2027-06-27'), to('2027-06-28')], [[], []]);
  assert.deepEqual(to('2027-07-05'), ['DB -5 web-01']);
});

it('a clock that was wrong once takes no warning away', () => {
  const { to } = watching({ DB: '2027-06-30' });
  assert.deepEqual(to('2028-06-01'), ['DB -337 web-01']);
  assert.deepEqual(['2027-06-02', '2027-06-16', '2027-06-27', '2027-06-30'].map(to), [[], ['DB 14 web-01'], ['DB 3 web-01'], ['DB 0 web-01']]);
});

it('begins anew with each unlock, which has shown what is near, and ends with the service', () => {
  const { at, to, watch, minutes } = watching({ DB: '2027-06-30' });
  at.isOpen = false;
  assert.deepEqual(to('2027-06-29'), []);
  at.isOpen = true;
  assert.deepEqual([to('2027-06-29'), to('2027-06-30')], [[], ['DB 0 web-01']]);
  watch.stop();
  assert.equal(minutes.length, 0);
});
