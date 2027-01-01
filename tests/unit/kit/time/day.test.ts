import assert from 'node:assert/strict';
import { it } from 'node:test';

import { dayAfter, daysBetween, isDay } from '../../../../src/kit/time/index.ts';

const DAY = 86_400_000;
const dayOf = (number: number) => new Date(number * DAY).toISOString().slice(0, 10);

it('agrees with the calendar of the language, over four centuries and around each turn of a year', () => {
  const first = Date.parse('1999-12-30T00:00:00Z') / DAY;
  for (let at = 0; at < 146_100; at += at % 365 < 3 ? 1 : 29) {
    const day = dayOf(first + at);
    assert.deepEqual([dayAfter('1999-12-30', at), daysBetween('1999-12-30', day), daysBetween(day, '1999-12-30') + at, dayAfter(day, -at)], [day, at, 0, '1999-12-30']);
  }
});

it('knows which days there are, and ends with the year 9999', () => {
  for (const good of ['2028-02-29', '2000-02-29', '9999-12-31', '0001-01-01']) assert.ok(isDay(good), good);
  for (const bad of ['2027-02-29', '2100-02-29', '2027-13-01', '2027-00-10', '2027-04-31', '2027-4-1', '27-04-01', '2027-04-01 ', '', '2027-04-01T00:00:00.000Z']) assert.ok(!isDay(bad), bad);
  assert.deepEqual([dayAfter('9999-12-31', 1), dayAfter('9999-12-30', 1)], [null, '9999-12-31']);
});
