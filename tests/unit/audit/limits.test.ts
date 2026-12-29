/** What an agent, a neighbour or a slow reader could use up. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, it } from 'node:test';

import { AuditProblem, readAudit } from '../../../src/audit/index.ts';
import { asProblem } from '../../../src/audit/problem.ts';
import { refused, setUp, START, started } from './support.ts';

describe('names of refusals', () => {
  it('made-up operations count like made-up targets, and refusals without a name do not', (t) => {
    const { open, read } = setUp(t);
    const log = open();
    for (const call of ['run', 'status', 'cancel'] as const) log.record({ at: START, type: 'refused', client: 'a', call, reason: 'not-found' });
    for (let n = 0; n < 50; n++) log.record({ at: START + n, type: 'refused', client: 'a', call: 'plan', reason: 'operation-not-covered', operation: `op.x${n}`, target: 't' });
    const seen = read().flatMap((line) => (line.kind === 'refusal' && line.call === 'plan' ? [[line.operation, line.target, line.count, line.last.slice(-4)]] : []));
    assert.deepEqual(seen, [['op.x0', 't', 1, '000Z'], ['op.x1', 't', 1, '001Z'], [null, null, 48, '049Z']]);
  });

  it('are found by the time they were counted last, which is the one that is printed first', (t) => {
    const { open, read } = setUp(t);
    const log = open();
    for (const at of [START + 1_000, START + 5_000]) log.record(refused('web-02', at));
    const found = (since: number, before: number) => read({ since: START + since, before: START + before }).filter(({ kind }) => kind === 'refusal').length;
    assert.deepEqual([found(0, 1_000), found(0, 1_001), found(2_000, 3_000), found(5_000, 9_000), found(5_001, 9_000)], [0, 0, 0, 1, 0]);
    assert.deepEqual(read({ unconfirmed: true }), [], 'and are no jobs');
  });
});

it('every entry can be reached page by page, also behind refusals that come again and again', (t) => {
  const { open, read } = setUp(t, { jobs: 9, days: 9, names: 99 });
  const log = open();
  for (let n = 0; n < 12; n++) log.record(refused(`t-${n}`, START + n));
  log.record(started('hidden', START + 100));
  for (let n = 0; n < 12; n++) log.record(refused(`t-${n}`, START + 200 + n));
  const seen: string[] = [];
  let before: number | undefined;
  for (let page = 0; page < 9; page++) {
    const lines = read({ last: 5, before });
    const [oldest] = lines;
    if (oldest === undefined) break;
    seen.push(...lines.map((line) => (line.kind === 'job' ? line.job_id : line.kind)));
    before = Date.parse(oldest.kind === 'job' ? oldest.started : oldest.kind === 'refusal' ? oldest.last : oldest.at);
  }
  assert.deepEqual([seen.length, seen.includes('hidden')], [14, true]);
});

it('the last entry waits for a program that holds the file for a moment, the others do not', async (t) => {
  const { open, file, read } = setUp(t);
  const log = open();
  const { held, closed } = holder(file, 300, 'BEGIN IMMEDIATE');
  await held;
  assert.throws(() => log.record(refused('web-02')), /locked/);
  assert.equal(log.record({ at: START, type: 'service-stopped' }), 'kept');
  await closed;
  assert.deepEqual(read().map((line) => (line.kind === 'event' ? line.event : line.kind)), ['service_started', 'service_stopped']);
});

it('the side file shrinks again once a reader that stayed open is gone', (t) => {
  const { open, file } = setUp(t, { jobs: 9_999, days: 9, names: 9 });
  const log = open();
  const reader = new DatabaseSync(file, { readOnly: true });
  reader.exec('BEGIN');
  reader.prepare('SELECT count(*) FROM jobs').get();
  const size = () => statSync(`${file}-wal`).size;
  for (let n = 0; size() < 8_000_000; n++) log.record(started(`${n}`));
  reader.close();
  for (let n = 0; n < 1_000 && size() > 4_100_000; n++) log.record(started(`after-${n}`));
  assert.ok(size() <= 4_100_000, `${size()}`);
});

/** Another process that holds the file for a moment, and says when it does. */
function holder(file: string, ms: number, how = 'PRAGMA locking_mode = EXCLUSIVE; BEGIN EXCLUSIVE; CREATE TABLE held (x)'): { readonly held: Promise<unknown>; readonly closed: Promise<unknown> } {
  const code = `
    import { DatabaseSync } from 'node:sqlite';
    const database = new DatabaseSync(process.argv[1]);
    database.exec('${how}');
    process.stdout.write('held');
    setTimeout(() => { database.exec('ROLLBACK'); database.close(); }, ${ms});`;
  const child = spawn(process.execPath, ['--input-type=module', '-e', code, file], { stdio: ['ignore', 'pipe', 'inherit'] });
  return { held: new Promise((resolve) => child.stdout.once('data', resolve)), closed: new Promise((resolve) => child.once('close', resolve)) };
}

it('the reader and the start wait for a program that holds the file for a moment', async (t) => {
  const { open, file, read } = setUp(t);
  open().close();
  const starts = (): number => {
    open().close();
    return 1;
  };
  for (const act of [() => read().length, starts]) {
    const { held, closed } = holder(file, 300);
    await held;
    assert.ok(act() > 0);
    await closed;
  }
});

describe('what the errors of SQLite are called', () => {
  const failing = (errcode: number) => Object.assign(new Error('synthetic-1'), { errcode });
  const says = (errcode: number) => {
    const problem = asProblem(failing(errcode));
    assert.ok(problem instanceof AuditProblem);
    assert.equal(problem.message.includes('synthetic-1'), false);
    return problem.message;
  };
  it('busy, damaged or unusable, also with their finer numbers', () => {
    for (const busy of [5, 6, 261, 517]) assert.match(says(busy), /another program is using/, `${busy}`);
    for (const damaged of [11, 26, 779]) assert.match(says(damaged), /is damaged/, `${damaged}`);
    for (const other of [8, 13, 14, 266]) assert.match(says(other), /can't be read or written/, `${other}`);
  });
  it('any other error is ours, and is passed on', () => {
    const error = new Error('ours');
    assert.equal(asProblem(error), error);
  });
});

it('one damaged page anywhere stops the start', (t) => {
  const { open, file } = setUp(t, { jobs: 9_999, days: 9, names: 9 });
  const log = open();
  for (let n = 0; n < 400; n++) log.record(started(`${n}`));
  log.close();
  const good = readFileSync(file);
  const pages = good.length / 4096;
  for (const page of [Math.floor(pages / 2), pages - 1]) {
    const bytes = Buffer.from(good);
    bytes.fill(0xaa, page * 4096, (page + 1) * 4096);
    writeFileSync(file, bytes);
    assert.throws(() => open(), (error) => error instanceof AuditProblem && /is damaged/.test(error.message), `page ${page} of ${pages}`);
  }
});

it('reading makes no file', (t) => {
  const { folder } = setUp(t);
  const missing = path.join(folder, 'none.db');
  assert.throws(() => readAudit(missing, { unconfirmed: false, last: 1 }), AuditProblem);
  assert.equal(existsSync(missing), false);
});
