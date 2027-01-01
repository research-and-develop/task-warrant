/** What clients see of the trusted scripts, how they change under them, and which may run at the same time. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { trusted } from '../core/scripts/trusted.ts';
import { about, GOOD_LEFT, packing, planned, setUp, settle, started } from './fakes.ts';

const plain = { script: 'disk-report', target: 'web-01', arguments: {} };

describe('another version', () => {
  it('that is trusted after the plan: the client has to look again, and nothing starts', () => {
    const { client, target, shelf, entries } = setUp();
    const plan = planned(client);
    shelf.scripts = [trusted('disk-report', {}, 'c')];
    assert.deepEqual(client.run(plan), { status: 'outdated' });
    assert.equal(target.calls.length, 0);
    const refused = entries.at(-1);
    assert.deepEqual(refused?.type === 'refused' && [refused.reason, refused.script, refused.target], ['outdated', 'disk-report', 'web-01']);
    const answer = client.scripts({});
    assert.equal(answer.status === 'ok' && answer.scripts[0]?.version, 'c'.repeat(12));
    client.run(planned(client, plain));
    assert.equal(target.last.script.checksum, 'c'.repeat(64));
  });

  it('that could not be read for a moment does not slip in', () => {
    const { client, target, shelf } = setUp();
    const plan = planned(client);
    const next = [trusted('disk-report', {}, 'c')];
    let reads = 0;
    Object.defineProperty(shelf, 'scripts', { get: () => (reads++ === 0 ? [] : next) });
    assert.deepEqual([client.run(plan), target.calls.length], [{ status: 'denied' }, 0]);
    assert.deepEqual(client.run(plan), { status: 'outdated' });
  });

  it('does not touch a job that runs, and a script that lost its trust does not start', async () => {
    const { client, target, shelf } = setUp();
    const [plan, job] = [planned(client), started(client)];
    shelf.scripts = [];
    assert.equal(client.status(job).status, 'running');
    assert.deepEqual(client.run(plan), { status: 'denied' });
    target.last.end();
    await settle();
    assert.deepEqual(client.status(job), { status: 'succeeded', ...GOOD_LEFT, ...about(job) });
  });
});

describe('at the same time', () => {
  it('a script that changes something runs once on a target, for all clients, and on several targets', async () => {
    const { client, other, target } = setUp();
    const first = started(client, planned(client, packing()));
    const second = planned(other, packing());
    assert.deepEqual(other.run(second), { status: 'busy' });
    assert.equal(other.run(planned(other, packing('web-02'))).status, 'running');
    client.cancel(first);
    assert.deepEqual(other.run(second), { status: 'busy' }, 'told to stop is not stopped');
    target.calls[0]?.end();
    await settle();
    assert.equal(other.run(second).status, 'running');
  });

  it('the same holds when only one of the two versions changes something', () => {
    for (const [before, now] of [[null, 'x'], ['x', null]] as const) {
      const { client, other, shelf } = setUp();
      shelf.scripts = [trusted('disk-report', { changes: before })];
      started(client, planned(client, plain));
      shelf.scripts = [trusted('disk-report', { changes: now }, 'c')];
      assert.deepEqual(other.run(planned(other, plain)), { status: 'busy' });
    }
  });

  it('one that only reads runs as often as anybody likes, until all places are taken', () => {
    const { client, other } = setUp({ limits: { runningJobs: 4, storedJobs: 4 } });
    for (const one of [client, client, client, other, other]) assert.equal(one.run(planned(one)).status, 'running');
    assert.deepEqual([client.run(planned(client)), other.run(planned(other))], [{ status: 'busy' }, { status: 'busy' }]);
  });

  it('a script that lost its trust is stopped wherever it runs, and no other', () => {
    const { client, other, operator, target } = setUp();
    started(client, planned(client, packing()));
    started(other);
    operator.stopScripts(['pack-notes']);
    assert.deepEqual(target.calls.map(({ signal }) => signal.aborted), [true, false]);
  });
});

describe('the list', () => {
  it('tells what a script says of itself, for those that are open', () => {
    const { client, operator } = setUp();
    const allows = [{ scripts: 'all' as const, mayChange: false, targets: ['web-01'] }, { scripts: ['disk-report', 'gone'], mayChange: true, targets: ['web-01', 'web-02'] }];
    operator.open('never', [{ id: 'w', client: 'agent-01', environment: 'test', end: 'never', allows }], 'code');
    const report = { script: 'disk-report', version: 'a'.repeat(12), about: 'x', changes: null, login: null, minutes: 1, secrets: [], arguments: { limit: 'number 1 100' }, targets: 'all' as const };
    assert.deepEqual(client.scripts({}), { status: 'ok', servers: ['web-01', 'web-02'], scripts: [report], next: null });
  });

  it('comes in parts when it is long, however much each script says', () => {
    const names = Array.from({ length: 120 }, (_, at) => `script-${String(at).padStart(3, '0')}`);
    const words = Array.from({ length: 50 }, (_, at) => String(at).padStart(100, 'w'));
    for (const args of [[], [{ name: 'kind', kind: 'one-of' as const, words }, { name: 'other', kind: 'one-of' as const, words }]]) {
      const { client, shelf } = setUp();
      shelf.scripts = names.map((name) => trusted(name, { args }));
      const seen: string[] = [];
      for (let after: string | null = '', parts = 0; after !== null && parts < 120; parts += 1) {
        const answer = client.scripts(after === '' ? {} : { after });
        assert.ok(answer.status === 'ok' && answer.scripts.length > 0 && answer.scripts.length <= 50 && JSON.stringify(answer).length < 80 * 1024);
        seen.push(...answer.scripts.map(({ script }) => script));
        after = answer.next;
      }
      assert.deepEqual(seen, names);
    }
  });

  it('takes a name to go on after, and nothing else', () => {
    const { client } = setUp();
    for (const wrong of [null, [], { after: null }, { after: 'A' }, { after: 'x', all: true }, { all: true }]) assert.equal(client.scripts(wrong).status, 'invalid', JSON.stringify(wrong));
    const rest = client.scripts({ after: 'disk-report' });
    assert.deepEqual(rest.status === 'ok' && rest.scripts.map(({ script }) => script), ['pack-notes']);
  });
});
