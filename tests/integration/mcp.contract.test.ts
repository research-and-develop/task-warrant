/** contracts/v1/mcp.md and contracts/v1/jobs.md against the executable, over stdin and stdout. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { jobsCases, runJobsCase } from '../lib/jobs-cases.ts';
import { askOver, mcpCases, type Revision, runMcpCase } from '../lib/mcp-cases.ts';
import { startMcp } from './lib/mcp-process.ts';

describe('mcp contract v1', { concurrency: 4 }, () => {
  for (const mcpCase of mcpCases()) it(mcpCase.name, () => runMcpCase(mcpCase, startMcp()));
});

const REVISIONS: readonly Revision[] = ['modern', '2025-11-25', '2025-06-18'];

for (const revision of REVISIONS) {
  describe(`jobs contract v1 over MCP, ${revision}`, { concurrency: 4 }, () => {
    for (const jobsCase of jobsCases()) {
      it(jobsCase.name, async () => {
        const peer = startMcp();
        await runJobsCase(jobsCase, await askOver(peer, revision));
        assert.deepEqual(await peer.close(), []);
      });
    }
  });
}
