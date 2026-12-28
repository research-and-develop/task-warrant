/** Several processes at once: what one does, and what happens to it, must not matter to the others. */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

import type { JsonObject } from '../lib/matching.ts';
import type { Ask } from '../lib/jobs-cases.ts';
import { askOver } from '../lib/mcp-cases.ts';
import { place } from './lib/service-process.ts';

const disk = (target: string) => ({ operation: 'host.disk_usage', target, arguments: { mount: '/' } });

async function start(ask: Ask, target: string): Promise<{ readonly plan: JsonObject; readonly job: JsonObject }> {
  const planned = await ask('plan', disk(target));
  const plan = { plan_id: planned['plan_id'] ?? '' };
  const answer = await ask('run', plan);
  return { plan, job: { job_id: answer['job_id'] ?? '' } };
}

describe('twarrantd and its agents, as processes', { concurrency: 4 }, () => {
  it('an agent sees only its own plans and jobs', async (t) => {
    const { service, agent } = place(t, 'a', 'b');
    await service().ready;
    const [a, b] = [await askOver(agent('a'), 'modern'), await askOver(agent('b'), 'modern')];
    const { plan, job } = await start(a, 'slow-01');
    for (const [call, input] of [['run', plan], ['status', job], ['cancel', job]] as const) assert.deepEqual(await b(call, input), { status: 'not_found' }, call);
    assert.equal((await a('cancel', job))['status'], 'cancelling');
  });

  it('an agent that is killed leaves its job running, the other agent alone, and finds the job again', async (t) => {
    const { service, agent, twarrant } = place(t, 'a', 'b');
    await service().ready;
    const [first, other] = [agent('a'), agent('b')];
    const [a, b] = [await askOver(first, 'modern'), await askOver(other, 'modern')];
    const { job } = await start(a, 'slow-01');
    await start(b, 'slow-01');
    first.child.kill('SIGKILL');
    await first.ended;
    assert.equal((await b('operations', {}))['status'], 'ok');
    assert.match(twarrant('status').stdout, /agents +1 connected\njobs +2 running/);
    const back = await askOver(agent('a'), 'modern');
    assert.equal((await back('cancel', job))['status'], 'cancelling');
    assert.equal((await back('status', job))['status'], 'cancelled');
  });

  it('a service that is killed and started again: the agent stays, says so, and goes on', async (t) => {
    const { service, agent } = place(t, 'a');
    const first = service();
    await first.ready;
    const a = await askOver(agent('a'), 'modern');
    const { plan } = await start(a, 'slow-01');
    first.child.kill('SIGKILL');
    await first.ended;
    assert.deepEqual(await a('operations', {}), { status: 'unavailable', reason: 'not_running' });
    assert.deepEqual(await a('run', plan), { status: 'unavailable', reason: 'not_running' });
    assert.match(await service().ready, /serving the demo/);
    assert.equal((await a('operations', {}))['status'], 'ok');
    assert.deepEqual(await a('run', plan), { status: 'not_found' }, 'nothing of the old service is left');
  });

  it('several services started at once, also over what a crash left: never two, and one can always start', async (t) => {
    const { service, agent, twarrant } = place(t, 'a');
    for (let round = 0; round < 3; round++) {
      const all = Array.from({ length: 6 }, () => service());
      const said = await Promise.all(all.map(({ ready }) => ready));
      assert.equal(said.filter((text) => text.includes('serving the demo')).length, 1, said.join(''));
      assert.equal(said.filter((text) => text.includes('already runs')).length, 5, said.join(''));
      const a = agent('a');
      assert.equal((await (await askOver(a, 'modern'))('operations', {}))['status'], 'ok');
      assert.equal(twarrant('lock').exitCode, 0);
      for (const { child } of all) child.kill('SIGKILL');
      await Promise.all(all.map(({ ended }) => ended));
    }
  });

  it('told to stop, it locks and ends with code 0', async (t) => {
    // Windows has no polite kill for a process without a window: tests/unit/daemon stands in for it.
    if (process.platform === 'win32') return;
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
      const { service, folder } = place(t);
      const { child, ready, ended } = service();
      await ready;
      child.kill(signal);
      const { code, output } = await ended;
      assert.deepEqual([code, output.includes('locked and stopped')], [0, true], signal);
      assert.equal(existsSync(path.join(folder, 'service.sock')), false);
    }
  });
});
