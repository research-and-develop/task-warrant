/** contracts/v1/jobs.md against the demo environment, case by case from the fixture. In-process, with the real clock. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { createDemo, DEMO_CLIENT } from '../../../src/demo/index.ts';
import { MemoryJournal } from '../../../src/service/index.ts';
import { jobsCases, runJobsCase } from '../../lib/jobs-cases.ts';
import type { JsonObject } from '../../lib/matching.ts';

describe('jobs contract v1, demo environment', () => {
  for (const jobsCase of jobsCases()) {
    it(jobsCase.name, async () => {
      const { forClient, operator } = createDemo();
      const client = forClient(DEMO_CLIENT);
      await runJobsCase(jobsCase, (call, input) => Promise.resolve(JSON.parse(JSON.stringify(client[call](input))) as JsonObject));
      assert.deepEqual(await operator.lock(), { unconfirmed: 0 });
    });
  }

  it('a lock closes it for good, and everything is in the journal', async () => {
    const journal = new MemoryJournal(100);
    const { forClient, operator } = createDemo(undefined, undefined, journal);
    const client = forClient(DEMO_CLIENT);
    const plan = client.plan({ operation: 'host.disk_usage', target: 'slow-01', arguments: { mount: '/' } });
    assert.ok(plan.status === 'planned');
    assert.equal(client.run({ plan_id: plan.plan_id }).status, 'running');
    assert.deepEqual(await operator.lock(), { unconfirmed: 0 });
    assert.deepEqual(client.operations({}), { status: 'locked' });
    assert.deepEqual(journal.entries().map(({ type }) => type), ['session-opened', 'job-started', 'session-closed', 'job-ended', 'refused']);
  });
});
