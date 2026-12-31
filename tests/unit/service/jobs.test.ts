import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { trusted } from '../core/scripts/trusted.ts';
import { about, GOOD_LEFT, NOTHING_LEFT, planned, request, setUp, settle, START, started } from './fakes.ts';

describe('a job', () => {
  it('runs, and gives its result to its client', async () => {
    const { client, target, runtime } = setUp();
    const job = started(client);
    assert.equal(client.status(job).status, 'running');
    target.last.end();
    await settle();
    assert.deepEqual(client.status(job), { status: 'succeeded', ...GOOD_LEFT, ...about(job) });
    assert.equal(runtime.waiting, 0, 'no timer is left');
  });

  it('starts once, however often its plan is run', async () => {
    const { client, target } = setUp();
    const plan = planned(client);
    const ids = [client.run(plan), client.run(plan)].map((answer) => 'job_id' in answer && answer.job_id);
    target.last.end();
    await settle();
    const later = client.run(plan);
    assert.equal(ids[0], ids[1]);
    assert.ok('job_id' in later && later.job_id === ids[0] && later.status === 'succeeded');
    assert.equal(target.calls.length, 1);
  });

  it('cancel before finish: cancelled, and what it had printed is there', async () => {
    const { client, target, operator } = setUp();
    const job = started(client);
    assert.equal(client.cancel(job).status, 'cancelling');
    assert.equal(target.last.signal.aborted, true);
    target.last.end();
    await settle();
    assert.deepEqual(client.status(job), { status: 'cancelled', ...GOOD_LEFT, ...about(job) });
    assert.equal(operator.view().jobs[0]?.cleanup, 'confirmed');
  });

  it('that fails because it was told to stop is cancelled, not a problem', async () => {
    const { client, target, operator, entries } = setUp();
    const job = started(client);
    client.cancel(job);
    target.last.end({ ended: 'stopped', exitCode: null });
    await settle();
    assert.equal(client.status(job).status, 'cancelled');
    assert.equal(operator.view().jobs[0]?.problem, null);
    assert.equal(entries.filter(({ type }) => type === 'job-ended').length, 1);
  });

  it('finish before cancel: the result stays', async () => {
    const { client, target } = setUp();
    const job = started(client);
    target.last.end();
    await settle();
    assert.equal(client.cancel(job).status, 'succeeded');
    assert.equal(target.last.signal.aborted, false);
  });

  it('that is never confirmed ends anyway, and the operator sees it', async () => {
    const { client, target, runtime, operator, entries } = setUp();
    const job = started(client);
    client.cancel(job);
    await runtime.advance(19);
    assert.equal(client.status(job).status, 'cancelling');
    await runtime.advance(1);
    assert.deepEqual(client.status(job), { status: 'cancelled', ...NOTHING_LEFT, may_still_run: true, ...about(job) });
    assert.equal(operator.view().jobs[0]?.cleanup, 'unconfirmed');
    const recorded = () => entries.slice(2).map((entry) => [entry.type, 'returned' in entry ? entry.returned : null]);
    assert.deepEqual(recorded(), [['job-ended', false]]);
    target.last.end();
    await settle();
    assert.deepEqual(recorded(), [['job-ended', false], ['job-returned', null]]);
    assert.equal(client.status(job).status, 'cancelled');
    assert.equal(operator.view().jobs[0]?.cleanup, 'confirmed');
  });

  it('at its time limit is stopped, and what it printed is there once it is back', async () => {
    const { client, target, runtime, entries } = setUp();
    const job = started(client);
    await runtime.advance(99);
    assert.equal(client.status(job).status, 'running');
    await runtime.advance(1);
    assert.equal(client.status(job).status, 'cancelling');
    assert.equal(target.last.signal.aborted, true);
    assert.equal(client.cancel(job).status, 'cancelling', 'the first reason stays');
    target.last.end({ ended: 'stopped', exitCode: null, output: 'it hangs here' });
    await settle();
    assert.deepEqual(client.status(job), { status: 'failed', code: 'timed_out', ...NOTHING_LEFT, output: 'it hangs here', ...about(job) });
    const ends = entries.flatMap((entry) => (entry.type === 'job-ended' ? [[entry.status, entry.problem, entry.returned]] : []));
    assert.deepEqual(ends, [['failed', 'timed_out', true]], 'recorded once');
  });

  it('that never comes back after its time limit ends anyway', async () => {
    const { client, runtime } = setUp();
    const job = started(client);
    await runtime.advance(120);
    assert.deepEqual(client.status(job), { status: 'failed', code: 'timed_out', ...NOTHING_LEFT, may_still_run: true, ...about(job) });
  });

  it('may take as many minutes as its script says', async () => {
    const { client, runtime, shelf } = setUp();
    shelf.scripts = [trusted('disk-report', { minutes: 3 })];
    const job = started(client, planned(client, { script: 'disk-report', target: 'web-01', arguments: {} }));
    await runtime.advance(299);
    assert.equal(client.status(job).status, 'running');
    await runtime.advance(1);
    assert.equal(client.status(job).status, 'cancelling');
  });

  it('that ended by itself counts, also when a timer is late', async () => {
    const { client, target, runtime } = setUp();
    const job = started(client);
    runtime.time += 100; // the computer slept: time passed, no timer ran
    target.last.end();
    await settle();
    assert.equal(client.status(job).status, 'succeeded');
    assert.equal(runtime.waiting, 0);
  });

  it('failed: with the exit code and all that it printed, or why it never began', async () => {
    const { client, target, entries } = setUp();
    const failed = started(client);
    target.last.end({ exitCode: 3, errors: 'no such disk' });
    await settle();
    assert.deepEqual(client.status(failed), { status: 'failed', code: 'exit_code', ...GOOD_LEFT, exit_code: 3, errors: 'no such disk', ...about(failed) });
    const never = started(client);
    target.last.notStarted();
    await settle();
    assert.deepEqual(client.status(never), { status: 'failed', code: 'no_program', ...NOTHING_LEFT, ...about(never) });
    const ends = entries.flatMap((entry) => (entry.type === 'job-ended' ? [[entry.problem, entry.exitCode, entry.returned]] : []));
    assert.deepEqual(ends, [['exit_code', 3, true], ['no_program', null, true]]);
  });

  it('that leaves something behind frees its place, and everybody is told', async () => {
    const { client, target, operator, entries } = setUp({ limits: { runningJobs: 1 } });
    const job = started(client);
    target.last.end({ isAllGone: false });
    await settle();
    assert.deepEqual(client.status(job), { status: 'succeeded', ...GOOD_LEFT, may_still_run: true, ...about(job) });
    assert.equal(operator.view().jobs[0]?.cleanup, 'unconfirmed');
    const ended = entries.at(-1);
    assert.equal(ended?.type === 'job-ended' && ended.returned, false);
    started(client);
  });

  it('that left something behind after a lock is in its report', async () => {
    const { client, target, operator } = setUp();
    started(client);
    const report = operator.lock();
    target.last.end({ ended: 'stopped', exitCode: null, isAllGone: false });
    assert.deepEqual(await report, { unconfirmed: 1 });
  });

  it("does not pass on an error of the runner, not even to the operator", async () => {
    const { client, target, operator, entries } = setUp();
    const job = started(client);
    target.last.fail(new Error('password synthetic-1 refused'));
    await settle();
    assert.equal(client.status(job).status, 'failed');
    assert.equal(operator.view().jobs[0]?.problem, 'runner-failed');
    assert.doesNotMatch(JSON.stringify([client.status(job), operator.view(), entries]), /synthetic/);
  });
});

describe('a plan', () => {
  it('expires, but not once it was run', async () => {
    const { client, runtime, target } = setUp();
    const [unused, used] = [planned(client), planned(client)];
    const answer = client.plan(request());
    assert.equal(answer.status === 'planned' && answer.expires_at, new Date(START + 600).toISOString());
    started(client, used);
    target.last.end();
    await settle();
    await runtime.advance(599);
    assert.equal(client.run(unused).status, 'running');
    const late = planned(client);
    await runtime.advance(600);
    assert.equal(client.run(late).status, 'not_found');
    assert.equal(client.run(used).status, 'succeeded');
  });

  it('makes room by forgetting the oldest that was not run', () => {
    const { client } = setUp();
    const [used, first, second, third, fourth] = [planned(client), planned(client), planned(client), planned(client), planned(client)];
    assert.equal(client.run(used).status, 'not_found');
    assert.equal(client.run(first).status, 'not_found');
    const job = started(client, second);
    const fifth = planned(client);
    planned(client);
    assert.equal(client.run(third).status, 'not_found');
    assert.deepEqual(client.run(second), client.status(job));
    assert.equal(client.run(fourth).status, 'running');
    assert.equal(client.run(fifth).status, 'busy');
  });
});

describe('limits', () => {
  it("a client is busy with its own jobs only, until their targets have really stopped", async () => {
    const { client, other, target } = setUp();
    const plans = [planned(client), planned(client), planned(client)] as const;
    const job = started(client, plans[0]);
    started(client, plans[1]);
    assert.deepEqual(client.run(plans[2]), { status: 'busy' });
    assert.equal(other.run(planned(other)).status, 'running');
    client.cancel(job);
    assert.deepEqual(client.run(plans[2]), { status: 'busy' }, 'told to stop is not stopped');
    target.calls[0]?.end();
    await settle();
    assert.equal(client.run(plans[2]).status, 'running');
  });

  it('the oldest finished job and its plan are forgotten first, never a running one', async () => {
    const { client, target } = setUp();
    const running = started(client);
    const plan = planned(client);
    const finished = [started(client, plan)];
    for (let count = 0; count < 2; count += 1) {
      target.last.end();
      await settle();
      finished.push(started(client));
    }
    assert.deepEqual(finished.map((job) => client.status(job).status), ['not_found', 'succeeded', 'running']);
    assert.equal(client.run(plan).status, 'not_found');
    assert.equal(client.status(running).status, 'running');
  });
});
