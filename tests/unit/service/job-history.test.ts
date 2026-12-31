/** Which jobs the operator can still see after many others. */
import assert from 'node:assert/strict';
import { it } from 'node:test';

import { setUp, settle, started } from './fakes.ts';

it('the operator sees the last jobs, not all there ever were', async () => {
  const { client, operator, target } = setUp({ limits: { history: 2 } });
  const ids: string[] = [];
  for (let count = 0; count < 3; count += 1) {
    ids.push(started(client).job_id);
    target.last.end();
    await settle();
  }
  assert.deepEqual(operator.view().jobs.map(({ job }) => job), ids.slice(1));
});

it('a job that may have left something running stays in view longer than the others', async () => {
  const { client, operator, target } = setUp({ limits: { history: 2 } });
  const job = started(client);
  target.last.end({ isAllGone: false });
  await settle();
  for (let count = 0; count < 3; count += 1) {
    started(client);
    target.last.end();
    await settle();
  }
  assert.deepEqual([operator.view().jobs.length, operator.view().jobs[0]?.job], [2, job.job_id]);
  for (let count = 0; count < 9; count += 1) {
    started(client);
    target.last.end({ isAllGone: false });
    await settle();
  }
  assert.equal(operator.view().jobs.length, 4, 'but not for ever');
});
