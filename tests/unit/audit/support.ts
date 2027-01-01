/** A log in a folder of its own, small limits, and entries as the service writes them. */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { TestContext } from 'node:test';

import { type AuditLimits, type AuditLog, openAuditLog, type AuditQuestion, readAudit } from '../../../src/audit/index.ts';
import type { JournalEntry } from '../../../src/core/journal/events.ts';

export const START = Date.UTC(2026, 11, 29, 9);
export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;
export const SMALL: AuditLimits = { jobs: 3, days: 2, names: 2 };

export function setUp(t: Pick<TestContext, 'after'>, limits: AuditLimits = SMALL) {
  const folder = mkdtempSync(path.join(tmpdir(), 'tw-'));
  const file = path.join(folder, 'log.db');
  const opened: AuditLog[] = [];
  const open = (at = START, wanted = limits): AuditLog => {
    const log = openAuditLog(file, at, wanted);
    opened.push(log);
    return log;
  };
  t.after(() => {
    for (const log of opened) {
      try {
        log.close();
      } catch {
        // The test closed it.
      }
    }
    rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  });
  const read = (question: Partial<AuditQuestion> = {}) => readAudit(file, { unconfirmed: false, last: 1_000, ...question });
  /** The ids of the jobs that are there. */
  const jobs = (question: Partial<AuditQuestion> = {}) => read(question).flatMap((line) => (line.kind === 'job' ? [line.job_id] : []));
  /** As any other program of the account could. */
  const tamper = (sql: string): void => {
    const database = new DatabaseSync(file);
    database.exec(sql);
    database.close();
  };
  return { folder, file, open, read, jobs, tamper };
}

const facts = (job: string, client: string) => ({ job, client, script: 'disk-report', checksum: 'a'.repeat(64), target: 'web-01' });

export const started = (job: string, at = START, client = 'a', plan = `plan-${job}`): JournalEntry => ({ at, type: 'job-started', plan, environment: 'test', warrantId: 'w-1', ...facts(job, client) });
export const ended = (job: string, at = START + 1, returned = true): JournalEntry => ({ at, type: 'job-ended', status: 'succeeded', problem: null, exitCode: 0, returned, ...facts(job, 'a') });
export const refused = (target: string | null, at = START, client = 'a'): JournalEntry => ({
  ...{ at, type: 'refused', client, call: 'plan', reason: target === null ? 'malformed-request' : 'target-not-covered' },
  ...(target === null ? {} : { script: 'disk-report', target }),
});
