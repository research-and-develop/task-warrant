/** contracts/v1/service.md, and the cases of mcp.md and jobs.md again, with agents that share one service. */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { jobsCases, runJobsCase } from '../lib/jobs-cases.ts';
import { askOver, mcpCases, runMcpCase } from '../lib/mcp-cases.ts';
import { place, type Place } from './lib/service-process.ts';

const cases = [
  ...mcpCases().map((mcpCase) => ({ name: `mcp: ${mcpCase.name}`, run: (peer: ReturnType<Place['agent']>) => runMcpCase(mcpCase, peer) })),
  ...jobsCases().map((jobsCase) => ({
    name: `jobs: ${jobsCase.name}`,
    async run(peer: ReturnType<Place['agent']>) {
      await runJobsCase(jobsCase, await askOver(peer, 'modern'));
      assert.deepEqual(await peer.close(), []);
    },
  })),
];

/** One service for all, and an agent of its own for each case: nobody sees what another did. */
describe('mcp and jobs contract v1, through a shared service', { concurrency: 4 }, () => {
  let shared: Place;
  const undo: (() => void | Promise<void>)[] = [];
  before(async () => {
    shared = place({ after: (run) => void undo.push(run as () => void) }, ...cases.map((_, index) => `case-${index}`));
    await shared.openFor('--all');
    await shared.completes();
  });
  after(async () => {
    for (const run of undo) await run();
  });
  for (const [index, { name, run }] of cases.entries()) it(name, () => run(shared.agent(`case-${index}`)));
});

describe('service contract v1', { concurrency: 4 }, () => {
  it('clients: add, list and remove work without a service, and never replace a key', (t) => {
    const { twarrant } = place(t);
    assert.deepEqual(twarrant('clients', 'list'), { exitCode: 0, stdout: '', stderr: '' });
    assert.match(twarrant('clients', 'add', 'codex').stdout, /\n +codex mcp add \S+ -- node ("|').+index\.js\1 mcp --client codex --data /);
    const again = twarrant('clients', 'add', 'codex');
    assert.deepEqual([again.exitCode, again.stdout], [1, '']);
    assert.equal(twarrant('clients', 'add', 'a').exitCode, 0);
    assert.equal(twarrant('clients', 'list').stdout, 'a\ncodex\n');
    assert.equal(twarrant('clients', 'remove', 'a').exitCode, 0);
    assert.equal(twarrant('clients', 'remove', 'a').exitCode, 1);
    assert.equal(twarrant('clients', 'list').stdout, 'codex\n');
  });

  it('status and lock without a service: exit code 1, nothing on stdout', (t) => {
    const { twarrant } = place(t);
    for (const command of ['status', 'lock']) {
      const { exitCode, stdout, stderr } = twarrant(command);
      assert.deepEqual([exitCode, stdout], [1, ''], command);
      assert.match(stderr, new RegExp(`^twarrant ${command}: [^\\n]+\\n$`));
    }
  });

  it('a lock reaches the jobs of every agent, and is final', async (t) => {
    const { openFor, agent, twarrant } = place(t, 'a', 'b');
    await openFor('a', 'b');
    const asks = await Promise.all(['a', 'b'].map(async (client) => askOver(agent(client), 'modern')));
    const jobs = [];
    for (const ask of asks) {
      const plan = await ask('plan', { script: 'slow-report', target: 'web-01', arguments: {} });
      jobs.push(await ask('run', { plan_id: plan['plan_id'] ?? '' }));
    }
    assert.match(twarrant('status').stdout, /^session +open, until \S+Z\nagents +2 connected\njobs +2 running\n$/);
    assert.deepEqual(twarrant('lock'), { exitCode: 0, stdout: 'locked\n', stderr: '' });
    for (const [index, ask] of asks.entries()) {
      assert.deepEqual(await ask('status', { job_id: jobs[index]?.['job_id'] ?? '' }), { status: 'locked' });
      assert.deepEqual(await ask('scripts', {}), { status: 'locked' });
    }
    assert.match(twarrant('status').stdout, /^session +locked\nagents +2 connected\njobs +0 running\n$/);
  });
});
