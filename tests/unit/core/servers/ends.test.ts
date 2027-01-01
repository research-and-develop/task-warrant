import assert from 'node:assert/strict';
import { it } from 'node:test';

import { daysLeft, endingIn, isSoon, readEnds } from '../../../../src/core/servers/ends.ts';

const TODAY = '2027-01-31';

it('an end is a day, a number of days or "never", and nothing is guessed', () => {
  const TABLE = [['never', 'never'], ['2027-06-30', '2027-06-30'], [' 2027-01-31 ', TODAY], ['0d', TODAY], ['29d', '2027-03-01'], ['365d', '2028-01-31']] as const;
  for (const [given, ends] of TABLE) assert.deepEqual(readEnds(given, TODAY), { ends }, given);
  for (const bad of ['', 'Never', '2027-02-29', '30.06.2027', '90', '-5d', '90 d', '99999999d', '1h', '2027-6-30']) assert.equal(readEnds(bad, TODAY), 'bad', bad);
  assert.equal(readEnds('2027-01-30', TODAY), 'past');
  assert.deepEqual(['never', null, '2027-02-02', '2027-01-30'].map((ends) => daysLeft(ends, TODAY)), [null, null, 2, -1]);
});

it('the same secret with the same end is one, and the first to end comes first', () => {
  const servers = [
    { name: 'db-01', ends: { DB: '2027-02-14', KEY: 'never', OLD: null } },
    { name: 'web-01', ends: { DB: '2027-02-14', API: '2027-01-01', LATER: '2027-02-15' } },
    { name: 'web-02', ends: { DB: '2027-02-10' } },
  ];
  assert.deepEqual(endingIn(servers, isSoon(TODAY)), [
    { secret: 'API', ends: '2027-01-01', servers: ['web-01'] },
    { secret: 'DB', ends: '2027-02-10', servers: ['web-02'] },
    { secret: 'DB', ends: '2027-02-14', servers: ['db-01', 'web-01'] },
  ]);
});
