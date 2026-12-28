import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { it } from 'node:test';

import type { ClientSide } from '../../../src/core/jobs/client-side.ts';
import { waitingSide } from '../../../src/core/jobs/waiting.ts';
import { createTools } from '../../../src/mcp/tools.ts';
import { clockOf, planned, request, setUp as setUpService, settle, started } from '../service/fakes.ts';

function setUp(limits = {}) {
  const service = setUpService({ limits: { jobMs: 60_000, ...limits } });
  const tools = createTools(waitingSide(service.client, clockOf(service.runtime)));
  const call = (name: string, args: object, signal = new AbortController().signal) => {
    const tool = tools.find((candidate) => candidate.name === `twarrant_${name}`) ?? assert.fail(name);
    return tool.call({ ...args }, signal);
  };
  /** Asks for a job's status and tells how far it got. */
  const watch = (args: object, signal?: AbortSignal) => {
    const seen: { status: string | null } = { status: null };
    void call('jobs_status', args, signal).then(({ answer }) => { seen.status = (answer as { status: string }).status; });
    return seen;
  };
  return { ...service, tools, call, watch };
}

it('five tools, and none to open, unlock or approve', () => {
  const names = setUp().tools.map(({ name }) => name);
  assert.deepEqual(names, ['twarrant_operations_list', 'twarrant_jobs_plan', 'twarrant_jobs_run', 'twarrant_jobs_status', 'twarrant_jobs_cancel']);
});

it('each tool reaches its call', async () => {
  const { call, target } = setUp();
  assert.equal(((await call('operations_list', {})).answer as { status: string }).status, 'ok');
  const plan = (await call('jobs_plan', request())).answer as { plan_id: string };
  const job = (await call('jobs_run', { plan_id: plan.plan_id })).answer as { job_id: string; status: string };
  assert.equal(job.status, 'running');
  assert.equal(((await call('jobs_cancel', { job_id: job.job_id })).answer as { status: string }).status, 'cancelling');
  assert.equal(target.last.signal.aborted, true);
});

it('only a malformed call is an error; every refusal is an answer', async () => {
  const { call, operator } = setUp();
  const status = async (name: string, args: object) => {
    const { answer, isError } = await call(name, args);
    return [(answer as { status: string }).status, isError];
  };
  assert.deepEqual(await status('jobs_plan', {}), ['invalid', true]);
  assert.deepEqual(await status('jobs_plan', request('db-01')), ['denied', false]);
  assert.deepEqual(await status('jobs_status', { job_id: 'x' }), ['not_found', false]);
  await operator.lock();
  for (const [name, args] of [['operations_list', {}], ['jobs_plan', request()], ['jobs_run', { plan_id: 'x' }], ['jobs_status', { job_id: 'x' }], ['jobs_cancel', { job_id: 'x' }]] as const) {
    assert.deepEqual(await status(name, args), ['locked', false], name);
  }
});

it('status answers as soon as the job has ended', async () => {
  const { client, runtime, target, watch } = setUp();
  const seen = watch(started(client));
  await runtime.advance(5_000);
  assert.equal(seen.status, null);
  target.last.answer();
  await settle();
  await runtime.advance(100);
  assert.equal(seen.status, 'succeeded');
});

it('status gives up after ten seconds and says "running"', async () => {
  const { client, runtime, watch } = setUp();
  const timers = runtime.waiting;
  const seen = watch(started(client));
  await runtime.advance(9_999);
  assert.equal(seen.status, null);
  await runtime.advance(100);
  assert.equal(seen.status, 'running');
  assert.equal(runtime.waiting, timers + 1, 'only the time limit of the job is left');
});

it('status also waits while a job is being cancelled', async () => {
  const { client, runtime, target, watch } = setUp({ cleanupMs: 5_000 });
  const job = started(client);
  client.cancel(job);
  const seen = watch(job);
  await runtime.advance(1_000);
  assert.equal(seen.status, null);
  target.last.fail(new Error('stopped'));
  await settle();
  await runtime.advance(100);
  assert.equal(seen.status, 'cancelled');
});

it('a lock ends the waiting', async () => {
  const { client, operator, runtime, watch } = setUp();
  const seen = watch(started(client));
  await settle();
  void operator.lock();
  await runtime.advance(100);
  assert.equal(seen.status, 'locked');
});

it('when nobody waits any more it ends at once, leaves no timer and does not touch the job', async () => {
  const { client, runtime, target, watch } = setUp();
  const job = started(client);
  const timers = runtime.waiting;
  const request = new AbortController();
  const seen = watch(job, request.signal);
  await settle();
  assert.equal(runtime.waiting, timers + 1);
  request.abort();
  await settle();
  assert.notEqual(seen.status, null);
  assert.equal(runtime.waiting, timers);
  assert.equal(target.last.signal.aborted, false);
  assert.equal(client.status(job).status, 'running');
});

it('waiting writes nothing to the journal', async () => {
  const { client, entries, runtime, watch } = setUp();
  const job = started(client, planned(client));
  const before = entries.length;
  watch(job);
  await runtime.advance(10_100);
  assert.equal(entries.length, before);
});

it('it asks every 100 ms, holds one listener at a time, and never asks for somebody who left', async () => {
  const { runtime } = setUp();
  let asked = 0;
  const status: ClientSide['status'] = () => {
    asked += 1;
    return { status: 'running', job_id: 'x', operation: 'host.disk_usage', target: 'web-01' };
  };
  const other = () => assert.fail('only status is asked');
  const tool = createTools(waitingSide({ operations: other, plan: other, run: other, status, cancel: other }, clockOf(runtime))).find(({ name }) => name === 'twarrant_jobs_status');
  const request = new AbortController();
  const answer = tool?.call({ job_id: 'x' }, request.signal);
  await settle();
  await runtime.advance(1_000);
  assert.equal(asked, 11);
  assert.equal(getEventListeners(request.signal, 'abort').length, 1);
  request.abort();
  await answer;
  assert.equal(asked, 11);
});
