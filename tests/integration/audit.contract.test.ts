/** contracts/v1/audit.md, with a log that the service itself has written. */
import assert from 'node:assert/strict';
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

import type { JsonObject } from '../lib/matching.ts';
import { askOver } from '../lib/mcp-cases.ts';
import { place, type Place } from './lib/service-process.ts';

const disk = (target: string) => ({ script: 'disk-report', target, arguments: { limit: 80 } });
const SLOW = { script: 'slow-report', target: 'web-01', arguments: {} };

function lines({ twarrant }: Place, ...args: string[]): JsonObject[] {
  const { exitCode, stdout, stderr } = twarrant('audit', '--json', ...args);
  assert.deepEqual([exitCode, stderr], [0, '']);
  return stdout.split('\n').filter((line) => line !== '').map((line) => JSON.parse(line) as JsonObject);
}

const TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/;
const FIELDS: Readonly<Record<string, readonly string[]>> = {
  job: ['kind', 'job_id', 'plan_id', 'client', 'environment', 'script', 'checksum', 'target', 'warrant', 'started', 'ended', 'status', 'problem', 'exit_code', 'returned'],
  refusal: ['kind', 'client', 'call', 'reason', 'script', 'target', 'count', 'first', 'last'],
  event: ['kind', 'at', 'event'],
};

describe('audit contract v1', { concurrency: 4 }, () => {
  it('without a service, and before there is a log', (t) => {
    const here = place(t);
    assert.deepEqual(here.twarrant('audit'), { exitCode: 0, stdout: 'nothing recorded\n', stderr: '' });
    assert.deepEqual(lines(here), []);
    const { exitCode, stdout, stderr } = here.twarrant('audit', 'some-plan');
    assert.deepEqual([exitCode, stdout], [1, '']);
    assert.match(stderr, /^twarrant audit: [^\n]*so far[^\n]*\n$/);
  });

  it('shows what each agent did and was refused, while the service runs and after', async (t) => {
    const here = place(t, 'a', 'b');
    const service = await here.openFor('a', 'b');
    const [a, b] = await Promise.all(['a', 'b'].map(async (client) => askOver(here.agent(client), 'modern')));
    assert.ok(a !== undefined && b !== undefined);
    const planId = String((await a('plan', disk('web-01')))['plan_id']);
    assert.equal(here.twarrant('audit', planId).exitCode, 1, 'planned is not started');
    const jobId = String((await a('run', { plan_id: planId }))['job_id']);
    for (let n = 0; n < 3; n++) assert.equal((await b('plan', disk('web-99')))['status'], 'denied');
    const slow = await b('run', { plan_id: String((await b('plan', SLOW))['plan_id']) });

    // Until it has ended.
    await a('status', { job_id: jobId });
    const [byPlan] = lines(here, planId);
    assert.deepEqual([byPlan?.['job_id'], byPlan?.['client'], byPlan?.['target'], byPlan?.['environment']], [jobId, 'a', 'web-01', 'main']);
    assert.deepEqual(lines(here, jobId), [byPlan]);
    assert.deepEqual(lines(here, '--unconfirmed').map((line) => [line['job_id'], line['status']]), [[slow['job_id'], 'no_end_recorded']]);
    const [refusal] = lines(here, '--client', 'b').filter(({ kind }) => kind === 'refusal');
    assert.deepEqual([refusal?.['reason'], refusal?.['target'], refusal?.['count']], ['target_not_covered', 'web-99', 3]);

    assert.equal(here.twarrant('lock').exitCode, 0);
    const all = lines(here);
    assert.deepEqual(all.map((line) => line['event'] ?? line['client']), ['service_started', 'sign_in_changed', 'scripts_changed', 'servers_changed', 'session_opened', 'a', 'b', 'b', 'session_closed']);
    for (const line of all) {
      const fields = Object.keys(line);
      assert.deepEqual(fields.slice(0, FIELDS[String(line['kind'])]?.length), FIELDS[String(line['kind'])]);
      for (const name of ['at', 'started', 'first', 'last']) if (name in line) assert.match(String(line[name]), TIME);
    }
    const stopped = all.find((line) => line['job_id'] === slow['job_id']);
    assert.equal(stopped?.['status'], 'cancelled');
    assert.match(String(stopped['returned']), TIME);

    service.child.kill('SIGKILL');
    await service.ended;
    assert.deepEqual(lines(here), all, 'the same without a service');
    assert.equal(here.twarrant('audit').stdout.trimEnd().split('\n').length, all.length);
    assert.equal(lines(here, '--last', '2').length, 2);
    assert.deepEqual(lines(here, '--before', '2026-01-01'), []);
  });

  it('a service killed during a job: nobody knows how it ended, and the plan still finds it', async (t) => {
    const here = place(t, 'a');
    const first = await here.openFor('a');
    const ask = await askOver(here.agent('a'), 'modern');
    const planId = String((await ask('plan', SLOW))['plan_id']);
    await ask('run', { plan_id: planId });
    first.child.kill('SIGKILL');
    await first.ended;
    await here.openFor();
    const [job] = lines(here, planId);
    assert.deepEqual([job?.['status'], job?.['ended'], job?.['returned']], ['no_end_recorded', null, null]);
    assert.deepEqual(lines(here).map((line) => line['event'] ?? line['kind']), ['service_started', 'sign_in_changed', 'scripts_changed', 'servers_changed', 'session_opened', 'job', 'service_started', 'session_opened']);
  });

  it('a damaged log stops the service and is left alone; moved away whole, it can still be read', async (t) => {
    const here = place(t, 'a');
    const first = here.service();
    await first.ready;
    first.child.kill('SIGKILL');
    await first.ended;
    const elsewhere = path.join(here.folder, '..', 'old');
    mkdirSync(elsewhere, { mode: 0o700 });
    const before = lines(here);
    renameSync(path.join(here.folder, 'audit'), path.join(elsewhere, 'audit'));
    assert.deepEqual(lines(here), []);
    const old = here.at(elsewhere);
    assert.deepEqual(old('audit', '--json').stdout.trimEnd().split('\n').map((line) => JSON.parse(line) as JsonObject), before);

    mkdirSync(path.join(here.folder, 'audit'), { mode: 0o700 });
    writeFileSync(path.join(here.folder, 'audit', 'log.db'), 'something else that is no log at all. '.repeat(60));
    const second = await here.service().ended;
    assert.equal(second.code, 1);
    assert.match(second.output, /^twarrantd: the log is damaged[^\n]*\n$/);
    assert.equal(here.twarrant('audit').exitCode, 1);
  });
});
