/** The log on the disk, in-process except where a writer is killed. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { statSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { describe, it } from 'node:test';

import { DAY, ended, HOUR, refused, setUp, SMALL, START, started } from './support.ts';

describe('what was recorded', () => {
  it('is there after a restart, in the order it was written', (t) => {
    const { open, read } = setUp(t);
    const first = open();
    first.record({ at: START, type: 'session-opened', end: 'never', warrants: ['w-1'], agents: ['a'], factor: 'code' });
    first.record(started('j-1'));
    first.record(refused('web-02'));
    first.record(ended('j-1'));
    first.record({ at: START + 2, type: 'session-closed', why: 'locked' });
    first.record({ at: START + 3, type: 'service-stopped' });
    first.close();
    open(START + 4);
    const time = (ms: number) => `2026-12-29T09:00:00.00${ms}Z`;
    assert.deepEqual(read(), [
      { kind: 'event', at: time(0), event: 'service_started' },
      { kind: 'event', at: time(0), event: 'session_opened', until: 'never', warrants: ['w-1'], agents: ['a'], factor: 'code' },
      {
        ...{ kind: 'job', job_id: 'j-1', plan_id: 'plan-j-1', client: 'a', environment: 'test', script: 'disk-report', checksum: 'a'.repeat(64), target: 'web-01', warrant: 'w-1' },
        ...{ started: time(0), ended: time(1), status: 'succeeded', problem: null, exit_code: 0, returned: time(1) },
      },
      { kind: 'refusal', client: 'a', call: 'plan', reason: 'target_not_covered', script: 'disk-report', target: 'web-02', count: 1, first: time(0), last: time(0) },
      { kind: 'event', at: time(2), event: 'session_closed', why: 'locked' },
      { kind: 'event', at: time(3), event: 'service_stopped' },
      { kind: 'event', at: time(4), event: 'service_started' },
    ]);
  });

  it('of a job says whether its target gave it back, also later', (t) => {
    const { open, read, jobs } = setUp(t);
    const log = open();
    for (const job of ['j-1', 'j-2']) log.record(started(job));
    log.record(ended('j-1', START + 1, false));
    assert.deepEqual(jobs({ unconfirmed: true }), ['j-1', 'j-2']);
    assert.deepEqual(read({ unconfirmed: true }).map((line) => line.kind === 'job' && line.status), ['succeeded', 'no_end_recorded']);
    log.record({ at: START + 9, type: 'job-returned', job: 'j-1', client: 'a', script: 'disk-report', checksum: 'a'.repeat(64), target: 'web-01' });
    assert.deepEqual(jobs({ unconfirmed: true }), ['j-2']);
    log.record(ended('j-1', START + 1, false));
    assert.deepEqual(jobs({ unconfirmed: true }), ['j-2'], 'an end that is written late takes nothing back');
  });

  it('keeps its order when the clock is set back', (t) => {
    const { open, jobs } = setUp(t);
    const log = open();
    log.record(started('early', START));
    log.record(started('late', START - 5 * DAY));
    assert.deepEqual([jobs(), jobs({ last: 1 })], [['early', 'late'], ['late']]);
  });
});

describe('a share', () => {
  it('that is full stops only its client, and gives nothing of it away', (t) => {
    const { open, jobs } = setUp(t);
    const log = open();
    for (const job of ['1', '2', '3']) assert.equal(log.record(started(job)), 'kept');
    assert.equal(log.record(started('4')), 'full');
    assert.equal(log.record(started('b-1', START, 'b')), 'kept');
    assert.equal(log.record(ended('1')), 'kept', 'an end always has its place');
    log.close();
    assert.equal(open().record(started('5')), 'full', 'a restart changes nothing');
    assert.deepEqual(jobs(), ['1', '2', '3', 'b-1']);
  });

  it('gets room again once its oldest job is old enough', (t) => {
    const { open, jobs } = setUp(t);
    const log = open();
    for (const job of ['1', '2', '3']) log.record(started(job));
    log.record(refused(null, START + DAY));
    assert.equal(log.record(started('4', START + DAY)), 'full');
    log.record(refused(null, START + 2 * DAY));
    assert.equal(log.record(started('4', START + 2 * DAY)), 'kept');
    assert.deepEqual(jobs(), ['2', '3', '4']);
    assert.equal(log.record(started('5', START + 2 * DAY)), 'kept');
    assert.deepEqual(jobs(), ['3', '4', '5']);
  });

  it('a clock that jumps a year ahead, and back again, is two days and removes nothing', (t) => {
    const { open, jobs, read } = setUp(t, { ...SMALL, days: 3 });
    const log = open();
    for (const job of ['1', '2', '3']) log.record(started(job));
    log.record(refused('web-02'));
    for (const at of [START + 365 * DAY, START, START + 1, START + 2]) {
      log.record(refused(null, at));
      assert.equal(log.record(started('4', at)), 'full');
    }
    assert.deepEqual(jobs(), ['1', '2', '3']);
    assert.ok(read().some((line) => line.kind === 'refusal' && line.target === 'web-02'));
    log.record(refused(null, START + DAY));
    assert.equal(log.record(started('4', START + DAY)), 'kept', 'and time goes on after it');
  });
});

describe('refusals', () => {
  it('are counted per hour, and names beyond the limit are not kept', (t) => {
    const { open, read } = setUp(t);
    const log = open();
    for (const target of ['t-1', 't-2', 't-3', 't-4', 't-1', null]) log.record(refused(target));
    log.record(refused('t-3', START, 'b'));
    log.record(refused('t-3', START + HOUR));
    const seen = read().flatMap((line) => (line.kind === 'refusal' ? [[line.client, line.reason, line.target, line.count]] : []));
    assert.deepEqual(seen, [
      ['a', 'target_not_covered', 't-2', 1],
      ['a', 'target_not_covered', null, 2],
      ['a', 'target_not_covered', 't-1', 2],
      ['a', 'malformed_request', null, 1],
      ['b', 'target_not_covered', 't-3', 1],
      ['a', 'target_not_covered', 't-3', 1],
    ]);
  });

  it('and events go after their days, a few with each entry', (t) => {
    const { open, read } = setUp(t);
    const log = open();
    for (let hour = 0; hour < 30; hour++) log.record(refused('t-1', START - 9 * HOUR + hour * 1_000, `c-${hour}`));
    const refusals = () => read().filter(({ kind }) => kind === 'refusal').length;
    log.record(refused(null, START + DAY));
    assert.equal(refusals(), 31);
    log.record(refused(null, START + 2 * DAY));
    assert.equal(refusals(), 12);
    log.record(refused(null, START + 2 * DAY));
    assert.equal(refusals(), 2);
  });

  it('a year of flood by one agent leaves everything of another, and stays small', (t) => {
    const { open, jobs, file } = setUp(t, { jobs: 50, days: 90, names: 5 });
    const log = open();
    log.record(started('b-1', START, 'b'));
    log.record(ended('b-1'));
    for (let day = 0; day < 365; day++) {
      const at = START + day * DAY;
      for (let n = 0; n < 12; n++) log.record(refused(`t-${n}`, at));
      log.record(started(`a-${day}`, at));
    }
    assert.deepEqual(jobs({ client: 'b' }), ['b-1']);
    assert.ok(jobs({ client: 'a' }).length === 50);
    assert.ok(statSync(file).size < 1_000_000, `${statSync(file).size}`);
  });
});

it('entries that were lost are one line per hour, however often it happens', (t) => {
  const { open, read } = setUp(t);
  const log = open();
  for (const at of [START, START + 1, START + HOUR]) log.record({ at, type: 'entries-lost', count: 2 });
  assert.deepEqual(read().flatMap((line) => (line.kind === 'event' && line.event === 'entries_lost' ? [line.count] : [])), [4, 2]);
});

describe('when it can not be written', () => {
  it('another program holds it: fails at once, and works again after', (t) => {
    const { open, file, jobs } = setUp(t);
    const log = open();
    const other = new DatabaseSync(file);
    other.exec('BEGIN IMMEDIATE');
    const before = performance.now();
    assert.throws(() => log.record(started('1')), /locked/);
    assert.ok(performance.now() - before < 1_000);
    other.close();
    assert.equal(log.record(started('1')), 'kept');
    assert.deepEqual(jobs(), ['1']);
  });

  it('it fails in the middle, as on a full disk: nothing of the entry stays, and what it removed is back', (t) => {
    const { open, jobs, tamper } = setUp(t);
    const log = open();
    for (const job of ['1', '2', '3']) log.record(started(job));
    log.record(refused(null, START + DAY));
    log.record(refused(null, START + 2 * DAY));
    log.close();
    for (const kind of ['FAIL', 'ROLLBACK']) {
      tamper(`CREATE TRIGGER t BEFORE INSERT ON jobs WHEN NEW.job = 'bad' BEGIN SELECT RAISE(${kind}, 'full'); END`);
      const again = open(START + 2 * DAY);
      assert.throws(() => again.record(started('bad', START + 2 * DAY)), /full/);
      assert.deepEqual(jobs(), ['1', '2', '3'], kind);
      again.close();
      tamper('DROP TRIGGER t');
    }
    const last = open(START + 2 * DAY);
    assert.throws(() => last.record({ ...started('4'), at: Number.NaN }));
    assert.throws(() => last.record(started('3', START + 2 * DAY)), 'one id, one job');
    assert.equal(last.record(started('4', START + 2 * DAY)), 'kept');
    assert.deepEqual(jobs(), ['2', '3', '4']);
  });
});

it('a writer that is killed loses nothing that it had confirmed', async (t) => {
  const { file, open } = setUp(t, { jobs: 1_000_000, days: 90, names: 100 });
  const code = `
    import { openAuditLog } from ${JSON.stringify(new URL('../../../src/audit/index.ts', import.meta.url).href)};
    const log = openAuditLog(process.argv[1], ${START});
    for (let n = 0; ; n++) {
      log.record({ at: ${START}, type: 'job-started', plan: 'p', environment: 'e', warrantId: 'w', job: process.argv[2] + n, client: 'a', script: 's', checksum: 'c', target: 't' });
      process.stdout.write(n + '\\n');
    }`;
  for (let round = 0; round < 4; round++) {
    const child = spawn(process.execPath, ['--input-type=module', '-e', code, file, `${round}-`], { stdio: ['ignore', 'pipe', 'inherit'] });
    let output = '';
    const enough = new Promise<void>((resolve) => child.stdout.on('data', (chunk: Buffer) => { output += chunk.toString(); if (output.length > 100 * (round + 1)) resolve(); }));
    const closed = new Promise((resolve) => child.once('close', resolve));
    await enough;
    child.kill('SIGKILL');
    await closed;
    const confirmed = Number(output.slice(0, output.lastIndexOf('\n')).split('\n').at(-1));
    open().close();
    const database = new DatabaseSync(file, { readOnly: true });
    const { n } = database.prepare('SELECT count(*) AS n FROM jobs WHERE job LIKE ?').get(`${round}-%`) as { n: number };
    database.close();
    assert.ok(confirmed > 0 && n >= confirmed + 1, `${n} of ${confirmed + 1}`);
  }
});
