/** contracts/v1/jobs.md against the demo environment, case by case from the fixture. In-process, with the real clock. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

import { openDemo, DEMO_CLIENT } from '../../../src/demo/index.ts';
import { readScript } from '../../../src/core/scripts/script.ts';
import { demoScripts } from '../../../src/demo/scripts.ts';
import { MemoryJournal } from '../../../src/service/index.ts';
import { jobsCases, runJobsCase } from '../../lib/jobs-cases.ts';
import type { JsonObject } from '../../lib/matching.ts';

describe('jobs contract v1, demo environment', () => {
  for (const jobsCase of jobsCases()) {
    it(jobsCase.name, async () => {
      const { forClient, operator } = openDemo();
      const client = forClient(DEMO_CLIENT);
      await runJobsCase(jobsCase, (call, input) => Promise.resolve(JSON.parse(JSON.stringify(client[call](input))) as JsonObject));
      assert.deepEqual(await operator.lock(), { unconfirmed: 0 });
    });
  }

  it('a lock closes it for good, and everything is in the journal', async () => {
    const journal = new MemoryJournal(100);
    const { forClient, operator } = openDemo(undefined, undefined, journal);
    const client = forClient(DEMO_CLIENT);
    const plan = client.plan({ script: 'slow-report', target: 'web-01', arguments: {} });
    assert.ok(plan.status === 'planned');
    assert.equal(client.run({ plan_id: plan.plan_id }).status, 'running');
    assert.deepEqual(await operator.lock(), { unconfirmed: 0 });
    assert.deepEqual(client.scripts({}), { status: 'locked' });
    assert.deepEqual(journal.entries().map(({ type }) => type), ['session-opened', 'job-started', 'session-closed', 'job-ended', 'refused']);
  });

  it('its made-up scripts say the same of themselves as the real ones that the cases run against a service', () => {
    for (const { header } of demoScripts) {
      const text = readFileSync(path.join(import.meta.dirname, '..', '..', 'fixtures', 'v1', 'scripts', `${header.name}.sh`), 'utf8');
      const read = readScript({ text, files: [] });
      assert.deepEqual(read.ok && read.script.header, header);
    }
  });
});
