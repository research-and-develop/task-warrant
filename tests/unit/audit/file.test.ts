/** Files that are not a log, or not a whole one, and readers beside the writer. */
import assert from 'node:assert/strict';
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { describe, it } from 'node:test';

import { AuditProblem, findInAudit, openAuditLog } from '../../../src/audit/index.ts';
import { ended, refused, setUp, START, started } from './support.ts';

const saying = (text: RegExp) => (error: unknown) => error instanceof AuditProblem && text.test(error.message);

describe('a file that can not be used stops the start and the reader, and stays as it is', () => {
  const texts = 'this is no database but some text that is long enough to look like a header '.repeat(100);
  const cases: readonly [name: string, spoil: (set: ReturnType<typeof setUp>) => void, says: RegExp][] = [
    ['another kind of file', ({ file }) => { writeFileSync(file, texts); }, /damaged/],
    ['the database of another program', ({ tamper }) => { tamper('CREATE TABLE theirs (x)'); }, /something else/],
    ['a newer version', ({ open, tamper }) => { open().close(); tamper('PRAGMA user_version = 7'); }, /another version/],
    ['half of it gone', ({ open, file }) => {
      const log = open();
      for (let n = 0; n < 200; n++) log.record(started(`${n}`, START, `c-${n}`));
      log.close();
      writeFileSync(file, readFileSync(file).subarray(0, 20_480));
    }, /damaged/],
  ];
  for (const [name, spoil, says] of cases) {
    it(name, (t) => {
      const set = setUp(t);
      spoil(set);
      const before = readFileSync(set.file);
      assert.throws(() => set.open(), saying(says));
      assert.throws(() => set.read(), saying(says));
      assert.deepEqual(readFileSync(set.file), before);
    });
  }
});

it('a folder in its place: says that it can not be read, not that it is damaged', (t) => {
  const { folder } = setUp(t);
  assert.throws(() => openAuditLog(folder, START), saying(/can't be read or written/));
});

it('a first start that was killed before it was done: the next one goes on', (t) => {
  const { open, file, read } = setUp(t);
  writeFileSync(file, '');
  assert.deepEqual(read(), []);
  const database = new DatabaseSync(file);
  database.exec('PRAGMA journal_mode = WAL');
  database.close();
  assert.deepEqual(read(), []);
  open();
  assert.equal(read().length, 1);
});

describe('rows that somebody changed', () => {
  const cases: Readonly<Record<string, string>> = {
    'an unknown status': "UPDATE jobs SET status = 'fine'",
    'an unknown event': "UPDATE events SET event = 'nothing'",
    'details that are no JSON': "UPDATE events SET event = 'session-closed', detail = '{'",
    'a time that is none': 'UPDATE jobs SET started = 9000000000000000',
    'an endless name': "UPDATE jobs SET target = hex(zeroblob(5000))",
  };
  for (const [name, sql] of Object.entries(cases)) {
    it(name, (t) => {
      const { open, read, tamper } = setUp(t);
      const log = open();
      log.record(started('1'));
      log.close();
      tamper(sql);
      assert.throws(() => read(), saying(/didn't write/));
    });
  }
});

describe('the reader', () => {
  it('waits for a file that is busy, and does not call it damaged', (t) => {
    const { open, file, read } = setUp(t);
    open().close();
    const other = new DatabaseSync(file);
    other.exec('PRAGMA locking_mode = EXCLUSIVE; BEGIN EXCLUSIVE; CREATE TABLE x (y)');
    assert.throws(() => read(), saying(/another program is using the log/));
    other.close();
  });

  it('sees one moment, chooses by client, time and number, and finds a job by its plan', (t) => {
    const { open, file, read, jobs } = setUp(t, { jobs: 9, days: 9, names: 9 });
    const log = open();
    for (const [n, client] of ['a', 'b', 'a', 'b'].entries()) log.record(started(`${n}`, START + n * 1_000, client));
    log.record(refused('web-02', START + 5_000));
    log.record(ended('0', START + 6_000));
    assert.deepEqual(jobs(), ['0', '1', '2', '3']);
    assert.deepEqual(read({ client: 'a' }).map(({ kind }) => kind), ['job', 'job', 'refusal']);
    assert.deepEqual(jobs({ since: START + 1_000, before: START + 3_000 }), ['1', '2']);
    assert.deepEqual(read({ last: 2 }).map(({ kind }) => kind), ['job', 'refusal']);
    assert.deepEqual(jobs({ client: 'b', unconfirmed: true, last: 1 }), ['3']);
    for (const id of ['2', 'plan-2']) assert.deepEqual(findInAudit(file, id).map((line) => line.kind === 'job' && line.job_id), ['2']);
    assert.deepEqual(findInAudit(file, "' OR 1=1 --"), []);
    // One script on several servers has one plan.
    for (const n of ['5', '6']) log.record(started(n, START + 9_000, 'a', 'plan-of-many'));
    assert.deepEqual(findInAudit(file, 'plan-of-many').map((line) => line.kind === 'job' && line.job_id), ['5', '6']);
  });

  it('leaves nothing behind that lets the side file grow', (t) => {
    const { open, file, read } = setUp(t, { jobs: 9_999, days: 9, names: 9 });
    const log = open();
    for (let n = 0; n < 1_500; n++) {
      log.record(started(`${n}`));
      if (n % 100 === 0) read();
    }
    assert.ok(statSync(`${file}-wal`).size < 6_000_000, `${statSync(`${file}-wal`).size}`);
  });
});
