/** One script on several servers: who gets in, whose turn it is, and what is left when something comes in between. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { ClientSide, GroupView } from '../../../src/core/jobs/client-side.ts';
import { trusted } from '../core/scripts/trusted.ts';
import { planned, setUp as plainSetUp, settle, warrant } from './fakes.ts';

const NAMES = Array.from({ length: 8 }, (_, index) => `web-${index + 1}`);
const LIMITS = { runningJobs: 4, runningInGroups: 3, runningInAll: 5, storedJobs: 4, storedGroups: 2 };
const ABOUT = { script: 'disk-report', version: 'a'.repeat(12) };

/** Eight servers, all open but the last one. */
function setUp(options: Parameters<typeof plainSetUp>[0] = {}) {
  const all = plainSetUp({ ...options, limits: { ...LIMITS, ...options.limits } });
  all.shelf.places = NAMES.map((name) => ({ name, hasLogin: true, secrets: 'all' }));
  const open = (end: number | 'never' = 'never') => all.operator.open(end, ['agent-01', 'agent-02'].map((client) => ({ ...warrant(client, end), allows: [{ scripts: 'all', mayChange: true, targets: NAMES.slice(0, 7) }] })), 'code');
  open();
  return { ...all, open };
}

const asking = (targets: 'all' | readonly string[], script = 'disk-report') => ({ script, targets, arguments: script === 'disk-report' ? { limit: 80 } : {} });

function begun(client: ClientSide, targets: 'all' | readonly string[] = 'all'): { readonly group_id: string } {
  const plan = client.plan(asking(targets));
  assert.ok(plan.status === 'planned', plan.status);
  const answer = client.run({ plan_id: plan.plan_id });
  assert.ok('group_id' in answer, answer.status);
  return { group_id: answer.group_id };
}

function seen(client: ClientSide, group: { readonly group_id: string }): GroupView {
  const answer = client.status(group);
  assert.ok('group_id' in answer, answer.status);
  return answer;
}
const numbers = (view: GroupView) => (view.status === 'ended' ? view.status : [view.ended, view.running, view.waiting]);

describe('one script on several servers', () => {
  it('takes turns, leaves a place for something else, and tells all in one answer', async () => {
    const { client, target, runtime } = setUp();
    const group = begun(client);
    assert.deepEqual(numbers(seen(client, group)), [0, 3, 4]);
    assert.equal(client.plan({ script: 'pack-notes', target: 'web-1', arguments: {} }).status, 'planned');
    target.calls[1]?.end({ output: 'disk full\nfine\n' });
    await settle();
    assert.deepEqual([numbers(seen(client, group)), target.calls.map((call) => call.target)], [[1, 3, 3], NAMES.slice(0, 4)]);
    target.calls[0]?.end({ exitCode: 255, output: '', errors: 'no answer' });
    for (const index of [2, 3, 4, 5, 6]) {
      target.calls[index]?.end();
      await settle();
    }
    assert.deepEqual(seen(client, group), {
      ...{ status: 'ended', group_id: group.group_id, ...ABOUT, servers: 7 },
      results: [{ on: ['web-1'], status: 'failed', code: 'exit_code', exit_code: 255, may_still_run: false }, { on: { all_but: ['web-1'] }, status: 'succeeded', exit_code: 0, may_still_run: false }],
      output: [{ on: { all_but: ['web-1'] }, text: 'fine' }, { on: ['web-2'], text: 'disk full' }],
      errors: [{ on: ['web-1'], text: 'no answer' }],
      shortened: false,
    });
    assert.equal(runtime.waiting, 0, 'no timer is left');
  });

  it('one of them can be read by itself, whatever became of it', async () => {
    const { client, target } = setUp();
    const group = begun(client, ['web-3', 'web-1', 'web-2', 'web-4']);
    assert.deepEqual(client.status({ ...group, target: 'web-4' }), { status: 'waiting', ...ABOUT, target: 'web-4' });
    target.last.end({ output: 'all of it\n  as it was\n' });
    client.cancel(group);
    for (const call of target.calls) call.end();
    await settle();
    const one = client.status({ ...group, target: 'web-2' });
    assert.ok('output' in one && typeof one.output === 'string');
    assert.equal(one.output, 'all of it\n  as it was\n');
    assert.deepEqual(client.status({ ...group, target: 'web-4' }), { status: 'skipped', reason: 'cancelled', ...ABOUT, target: 'web-4' });
    assert.deepEqual(client.status({ ...group, target: 'web-5' }), { status: 'not_found' });
    assert.ok('job_id' in one);
    assert.deepEqual(client.status({ job_id: one.job_id }), one, 'its job has an id like any other');
  });

  it('is started once, however often its plan is run', () => {
    const { client, target } = setUp();
    const group = begun(client, ['web-1', 'web-2']);
    assert.deepEqual(client.run({ plan_id: group.group_id }), client.status(group));
    assert.equal(target.calls.length, 2);
  });

  it('that only ends here stays readable, and the oldest makes room', async () => {
    const { client, target } = setUp();
    const end = async () => { for (const call of target.calls) call.end(); await settle(); };
    const first = begun(client, ['web-1']);
    await end();
    const second = begun(client, ['web-1']);
    const third = begun(client, ['web-2']);
    assert.deepEqual([client.status(first).status, client.run({ plan_id: first.group_id }).status], ['not_found', 'not_found']);
    const plan = client.plan(asking(['web-3']));
    assert.ok(plan.status === 'planned');
    assert.deepEqual(client.run({ plan_id: plan.plan_id }), { status: 'busy' }, 'two that have not ended make no room');
    await end();
    assert.equal(client.run({ plan_id: plan.plan_id }).status, 'running');
    assert.deepEqual([client.status(second).status, client.status(third).status], ['not_found', 'ended']);
  });

  it('two agents share the places, and the one that has none left goes on when the other is done', async () => {
    const { client, other, target } = setUp();
    const [mine, theirs] = [begun(client), begun(other)];
    assert.deepEqual([numbers(seen(client, mine)), numbers(seen(other, theirs))], [[0, 3, 4], [0, 1, 6]]);
    assert.deepEqual(other.status(mine), { status: 'not_found' });
    client.cancel(mine);
    for (const call of target.calls.slice(0, 3)) call.end();
    await settle();
    assert.deepEqual(numbers(seen(other, theirs)), [0, 3, 4]);
  });
});

describe('who gets in', () => {
  it('"all" is what the list shows, and a name that is not open refuses the whole plan', () => {
    const { client, shelf, entries } = setUp();
    shelf.places = shelf.places.map((place) => (place.name === 'web-2' ? { ...place, secrets: [] } : place));
    shelf.scripts = [trusted('disk-report', { secrets: ['DB_PASSWORD'] })];
    const list = client.scripts({});
    assert.ok(list.status === 'ok');
    assert.deepEqual([list.servers, list.scripts[0]?.targets], [NAMES.slice(0, 7), ['web-1', 'web-3', 'web-4', 'web-5', 'web-6', 'web-7']]);
    const plan = client.plan({ ...asking('all'), arguments: {} });
    assert.deepEqual(plan.status === 'planned' && plan.servers, 6);
    const before = entries.length;
    assert.deepEqual(client.plan({ ...asking(['web-1', 'web-8', 'db-9']), arguments: {} }), { status: 'denied', targets: ['web-8', 'db-9'] });
    assert.equal(entries.length - before, 1, 'one call is one refusal in the log');
  });

  it('a script that changes something takes one at a time, and only who may run it learns that', () => {
    const { client, operator, service } = setUp();
    assert.equal(client.plan(asking(['web-1'], 'pack-notes')).status, 'invalid');
    assert.equal(client.plan(asking('all', 'pack-notes')).status, 'invalid');
    operator.open('never', [{ ...warrant('agent-01'), allows: [{ scripts: 'all', mayChange: false, targets: 'all' }] }], 'code');
    assert.deepEqual(client.plan(asking(['web-1'], 'pack-notes')), { status: 'denied', targets: ['web-1'] });
    assert.deepEqual(client.plan(asking('all', 'pack-notes')), { status: 'denied', targets: [] });
    assert.deepEqual(service.forClient('agent-03').plan(asking('all')), { status: 'denied', targets: [] });
  });

  it('malformed input', () => {
    const { client } = setUp();
    const good = asking(['web-1']);
    const wrong = [{ ...good, targets: [] }, { ...good, targets: ['web-1', 'web-1'] }, { ...good, targets: 'web-1' }, { ...good, targets: ['web 1'] }, { ...good, targets: { 0: 'web-1' } }, { ...good, target: 'web-1' }, { ...good, arguments: {} }, { ...good, targets: Array(201).fill('x').map((x, index) => `${x}${index}`) }];
    assert.deepEqual(wrong.map((input) => client.plan(input).status), Array(wrong.length).fill('invalid'));
    const group = begun(client, ['web-1']);
    assert.deepEqual([{ ...group, job_id: 'x' }, { ...group, target: 1 }, { target: 'web-1' }].map((input) => client.status(input).status), ['invalid', 'invalid', 'invalid']);
    assert.equal(client.cancel({ ...group, target: 'web-1' }).status, 'invalid');
  });
});

describe('something comes in between', () => {
  it('a lock: what runs is told to stop, and nothing more begins when it is back', async () => {
    const { client, target, operator, open } = setUp();
    const group = begun(client);
    assert.equal(operator.view().waiting, 4);
    const locked = operator.lock();
    assert.deepEqual(target.calls.map(({ signal }) => signal.aborted), [true, true, true]);
    open();
    for (const call of target.calls) call.end();
    await locked;
    await settle();
    assert.deepEqual([target.calls.length, client.status(group), operator.view().waiting], [3, { status: 'not_found' }, 0]);
  });

  it('the end of the session, and nobody asks', async () => {
    const { client, target, runtime, open } = setUp();
    open(runtime.time + 50);
    begun(client);
    await runtime.advance(60);
    for (const call of target.calls) call.end();
    await settle();
    assert.equal(target.calls.length, 3);
  });

  it('a cancel: some have ended, some are stopped, and the rest never begins', async () => {
    const { client, target } = setUp();
    const group = begun(client);
    target.calls[0]?.end();
    await settle();
    const cancelled = client.cancel(group);
    assert.ok('group_id' in cancelled && cancelled.status === 'cancelling');
    for (const call of target.calls) call.end({ ended: 'stopped', exitCode: null, output: '' });
    await settle();
    const view = seen(client, group);
    assert.deepEqual(view.status === 'ended' && view.results, [
      { on: ['web-1'], status: 'succeeded', exit_code: 0, may_still_run: false },
      { on: ['web-2', 'web-3', 'web-4'], status: 'cancelled', exit_code: null, may_still_run: false },
      { on: ['web-5', 'web-6', 'web-7'], status: 'skipped', reason: 'cancelled' },
    ]);
    assert.deepEqual(client.cancel(group), view, 'once it has ended, nothing changes');
  });

  it('another version is trusted: what runs goes on, and the group never mixes the two', async () => {
    const { client, target, shelf } = setUp();
    const group = begun(client);
    shelf.scripts = [trusted('disk-report', { changes: 'everything' }, 'c')];
    for (const call of target.calls) call.end();
    await settle();
    const view = seen(client, group);
    assert.equal(target.calls.length, 3);
    assert.deepEqual(view.status === 'ended' && view.results.at(-1), { on: { all_but: NAMES.slice(0, 3) }, status: 'skipped', reason: 'outdated' });
  });

  it('the script loses its trust, or a server goes: what waits for it is skipped at once', async () => {
    const { client, target, operator } = setUp();
    const group = begun(client);
    operator.stopOn('web-5');
    assert.deepEqual(client.status({ ...group, target: 'web-5' }), { status: 'skipped', reason: 'denied', ...ABOUT, target: 'web-5' });
    operator.stopScripts(['disk-report']);
    assert.deepEqual(numbers(seen(client, group)), [4, 3, 0]);
    for (const call of target.calls) call.end();
    await settle();
    assert.equal(target.calls.length, 3);
  });

  it('a server that is closed when its turn comes is skipped, and the others go on', async () => {
    const { client, target, shelf } = setUp();
    const group = begun(client);
    shelf.places = shelf.places.filter(({ name }) => name !== 'web-4' && name !== 'web-6');
    for (let index = 0; index < 5; index++) {
      target.calls[index]?.end();
      await settle();
    }
    const view = seen(client, group);
    assert.deepEqual([view.status === 'ended' && view.results.at(-1), target.calls.map((call) => call.target)], [{ on: ['web-4', 'web-6'], status: 'skipped', reason: 'denied' }, ['web-1', 'web-2', 'web-3', 'web-5', 'web-7']]);
  });

  it('an older version of the script is still changing something there', async () => {
    const { client, other, target, shelf } = setUp();
    shelf.scripts = [trusted('disk-report', { changes: 'moves files' })];
    other.run(planned(other, { script: 'disk-report', target: 'web-1', arguments: {} }));
    shelf.scripts = [trusted('disk-report', {}, 'c')];
    const plan = client.plan({ script: 'disk-report', targets: ['web-1', 'web-2'], arguments: {} });
    const group = { group_id: plan.status === 'planned' ? plan.plan_id : assert.fail() };
    client.run({ plan_id: group.group_id });
    target.last.end();
    await settle();
    const view = seen(client, group);
    assert.deepEqual(view.status === 'ended' && view.results, [{ on: ['web-1'], status: 'skipped', reason: 'busy' }, { on: ['web-2'], status: 'succeeded', exit_code: 0, may_still_run: false }]);
  });

  it('a server that was removed stays closed when another one gets its name, unless all are open', () => {
    const { client, operator } = setUp();
    operator.stopOn('web-1');
    assert.deepEqual(client.plan(asking(['web-1', 'web-2'])), { status: 'denied', targets: ['web-1'] });
    operator.open('never', [{ ...warrant(), allows: [{ scripts: 'all', mayChange: true, targets: 'all' }] }], 'code');
    operator.stopOn('web-1');
    assert.equal(client.plan(asking(['web-1', 'web-2'])).status, 'planned');
  });

  it('nobody answers: all of them are named, with the whole error', async () => {
    const { client, target, shelf, operator } = setUp({ limits: { runningJobs: 200, runningInGroups: 200, runningInAll: 200, storedJobs: 200 } });
    shelf.places = Array.from({ length: 200 }, (_, at) => ({ name: `customer-web-${at}`, hasLogin: true, secrets: 'all' }));
    operator.open('never', [{ ...warrant(), allows: [{ scripts: 'all', mayChange: true, targets: 'all' }] }], 'code');
    const group = begun(client);
    for (const call of target.calls) call.end({ exitCode: 255, output: '', errors: `ssh: connect to host ${call.target} port 22: Connection timed out\n` });
    await settle();
    const view = seen(client, group);
    assert.deepEqual(view.status === 'ended' && [view.errors.length, view.shortened], [200, false]);
  });

  it('the log takes no more: nothing begins that is not in it', async () => {
    let kept = 2;
    const { client, target } = setUp({ record: (entry) => (entry.type === 'job-started' && kept-- <= 0 ? 'full' : 'kept') });
    const group = begun(client);
    for (const call of target.calls) call.end();
    await settle();
    const view = seen(client, group);
    assert.deepEqual([target.calls.length, view.status === 'ended' && view.results.at(-1)], [2, { on: { all_but: ['web-1', 'web-2'] }, status: 'skipped', reason: 'not_recorded' }]);
  });

  it('one that does not stop keeps its place, and the group ends without it', async () => {
    const { client, target, runtime } = setUp();
    const group = begun(client);
    client.cancel(group);
    await runtime.advance(30);
    const view = seen(client, group);
    assert.deepEqual(view.status === 'ended' && view.results[0], { on: ['web-1', 'web-2', 'web-3'], status: 'cancelled', exit_code: null, may_still_run: true });
    const next = begun(client);
    assert.deepEqual(numbers(seen(client, next)), [0, 0, 7], 'the three places for groups are still taken');
    assert.equal(client.run(planned(client, { script: 'pack-notes', target: 'web-1', arguments: {} })).status, 'running', 'and one is free for something else');
    for (const call of target.calls.slice(0, 3)) call.end();
    await settle();
    assert.deepEqual(numbers(seen(client, next)), [0, 3, 4]);
  });
});
