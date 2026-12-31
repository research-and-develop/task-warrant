/** A log that the version before wrote: it can be read as it is, and a service brings it to its own version. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { it, type TestContext } from 'node:test';

import { AuditProblem, lastUnlock, openAuditLog, readAudit, readNews } from '../../../src/audit/index.ts';

const SQL = readFileSync(path.join(import.meta.dirname, '..', '..', 'fixtures', 'v1', 'audit-log-1.sql'), 'utf8');
const ALL = { unconfirmed: false, last: 99 };
const LATER = Date.UTC(2026, 11, 29, 9);

function old(t: TestContext, more = ''): string {
  const folder = mkdtempSync(path.join(tmpdir(), 'tw-'));
  t.after(() => { rmSync(folder, { recursive: true, force: true }); });
  const file = path.join(folder, 'log.db');
  const database = new DatabaseSync(file);
  database.exec(SQL + more);
  database.close();
  return file;
}

const print = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex');
const versionOf = (file: string) => {
  const database = new DatabaseSync(file, { readOnly: true });
  const { user_version } = database.prepare('PRAGMA user_version').get() ?? {};
  database.close();
  return user_version;
};

it('is read without being changed, and says null for what it didn\'t know', (t) => {
  const file = old(t);
  const before = print(file);
  const lines = readAudit(file, ALL);
  assert.deepEqual(lines.map((line) => (line.kind === 'event' ? line.event : line.kind)), ['service_started', 'session_opened', 'job', 'refusal', 'session_closed', 'service_stopped']);
  const opened = lines[1];
  const job = lines[2];
  assert.deepEqual(job?.kind === 'job' && [job.script, job.checksum, job.exit_code], ['host.disk_usage', null, null], 'from before there were scripts');
  assert.deepEqual(opened?.kind === 'event' && opened.event === 'session_opened' && [opened.warrants, opened.agents, opened.factor], [['demo-a'], null, null]);
  const news = readNews(file, { after: 0, since: 0, anchor: null });
  assert.deepEqual([news?.events.length, news?.refusals.length, lastUnlock(file)?.line], [4, 1, opened]);
  assert.equal(print(file), before);
});

it('is continued by a service: everything old is still there, and new kinds of entries fit', (t) => {
  const file = old(t);
  const before = readAudit(file, ALL);
  const log = openAuditLog(file, LATER);
  log.record({ at: LATER + 1, type: 'sign-in-failed', reason: 'wrong-code' });
  log.record({ at: LATER + 2, type: 'sign-in-failed', reason: 'wrong-code' });
  log.record({ at: LATER + 3, type: 'sign-in-changed', what: 'password' });
  log.close();
  assert.equal(versionOf(file), 5);
  const lines = readAudit(file, ALL);
  assert.deepEqual(lines.slice(0, before.length), before);
  const [first, last] = [LATER + 1, LATER + 2].map((at) => new Date(at).toISOString());
  assert.deepEqual(lines.slice(before.length + 1), [
    { kind: 'event', at: last, event: 'sign_in_failed', reason: 'wrong_code', count: 2, first },
    { kind: 'event', at: new Date(LATER + 3).toISOString(), event: 'sign_in_changed', what: 'password' },
  ]);
  const again = openAuditLog(file, LATER + 4);
  again.record({ at: LATER + 5, type: 'sign-in-failed', reason: 'wrong-password' });
  again.close();
  openAuditLog(file, LATER + 6).close();
  const events = readAudit(file, ALL).slice(lines.length).map((line) => line.kind === 'event' && line.event);
  assert.deepEqual(events, ['service_started', 'sign_in_failed', 'service_started'], 'and again as a log of this version, in the right order');
});

it('stays whole when it can\'t be brought to this version', (t) => {
  const file = old(t, 'CREATE TABLE sign_ins (x);');
  assert.throws(() => openAuditLog(file, LATER), AuditProblem);
  assert.equal(versionOf(file), 1);
  assert.equal(readAudit(file, ALL).length, 6);
});

it('failed attempts are counted per hour and reason, and go when they are old enough', (t) => {
  const file = old(t);
  const log = openAuditLog(file, LATER, { jobs: 9, days: 2, names: 9 });
  const hour = 3_600_000;
  for (const [at, reason] of [[0, 'wrong-code'], [1, 'wrong-password'], [2, 'wrong-password'], [hour, 'wrong-password']] as const) log.record({ at: LATER + at, type: 'sign-in-failed', reason });
  const failed = () => readAudit(file, ALL).flatMap((line) => (line.kind === 'event' && line.event === 'sign_in_failed' ? [[line.reason, line.count]] : []));
  assert.deepEqual(failed(), [['wrong_code', 1], ['wrong_password', 2], ['wrong_password', 1]]);
  assert.deepEqual(readAudit(file, { ...ALL, client: 'a' }).filter(({ kind }) => kind === 'event'), []);
  assert.deepEqual(readAudit(file, { ...ALL, since: LATER + hour }).length, 1);
  for (let day = 1; day <= 3; day++) log.record({ at: LATER + day * 24 * hour, type: 'service-stopped' });
  assert.deepEqual(failed(), []);
  log.close();
});
