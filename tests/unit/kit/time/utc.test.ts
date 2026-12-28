import assert from 'node:assert/strict';
import { it } from 'node:test';

import { isUtcTime } from '../../../../src/kit/time/index.ts';

it('accepts times that exist and are written exactly so', () => {
  const good = ['2026-12-28T09:00:00.000Z', '2024-02-29T23:59:59.999Z', '2000-02-29T00:00:00.000Z', '2026-04-30T00:00:00.000Z', '2026-01-31T00:00:00.000Z'];
  assert.deepEqual(good.filter((text) => !isUtcTime(text)), []);
});

it('refuses everything else', () => {
  const bad = [
    ...['2026-02-29T09:00:00.000Z', '1900-02-29T09:00:00.000Z', '2026-04-31T09:00:00.000Z', '2026-01-32T09:00:00.000Z', '2026-13-01T09:00:00.000Z'],
    ...['2026-00-01T09:00:00.000Z', '2026-01-00T09:00:00.000Z', '2026-12-28T24:00:00.000Z', '2026-12-28T09:60:00.000Z', '2026-12-28T09:00:60.000Z'],
    ...['2026-12-28T09:00:00Z', '2026-12-28T09:00:00.000', '2026-12-28T09:00:00.000+00:00', '2026-12-28 09:00:00.000Z', '2026-12-28T09:00:00.000Z\n', ''],
  ];
  assert.deepEqual(bad.filter(isUtcTime), []);
});

it('agrees with the clock of the language on every day of 60 years', () => {
  for (let day = Date.UTC(1995, 0, 1); day < Date.UTC(2055, 0, 1); day += 86_400_000) assert.ok(isUtcTime(new Date(day).toISOString()));
});
