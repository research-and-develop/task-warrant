/** Reads the log, also while a service writes it, and lets go of it before anybody prints. */
import { DatabaseSync } from 'node:sqlite';

import { type AuditLine, EVENT_COLUMNS, eventLine, FAILED_COLUMNS, failedLine, jobLine, type Numbered, REFUSAL_COLUMNS, refusalLine } from './lines.ts';
import { guarded, hasSignIns, jobColumns, kindOf } from './tables.ts';

export interface AuditQuestion {
  readonly client?: string | undefined;
  /** Only jobs that their target hasn't given back. */
  readonly unconfirmed: boolean;
  /** From this moment on, and before that one: the time that is printed first, so that the oldest one printed leads to the next page. */
  readonly since?: number | undefined;
  readonly before?: number | undefined;
  /** At most so many, the newest. */
  readonly last: number;
}

const BUSY_WAIT_MS = 5_000;

/** The newest at the end. */
export const readAudit = (file: string, question: AuditQuestion): readonly AuditLine[] => reading<readonly AuditLine[]>(file, [], (database, version) => {
  const { client, unconfirmed, since = 0, before = Number.MAX_SAFE_INTEGER, last } = question;
  const mine = client === undefined ? '' : 'AND client = ?';
  const names = client === undefined ? [] : [client];
  const newest = (sql: string, read: (row: unknown) => Numbered) => database.prepare(`${sql} ORDER BY seq DESC LIMIT ?`).all(before, since, ...names, last).map(read);
  const lines = newest(`SELECT ${jobColumns(version)} FROM jobs WHERE started < ? AND started >= ? ${mine} ${unconfirmed ? 'AND returned IS NULL' : ''}`, jobLine);
  if (!unconfirmed) lines.push(...newest(`SELECT ${REFUSAL_COLUMNS} FROM refusals WHERE last < ? AND last >= ? ${mine}`, refusalLine));
  // An event belongs to no client.
  if (!unconfirmed && client === undefined) lines.push(...newest(`SELECT ${EVENT_COLUMNS} FROM events WHERE at < ? AND at >= ?`, eventLine));
  if (!unconfirmed && client === undefined && hasSignIns(version)) lines.push(...newest(`SELECT ${FAILED_COLUMNS} FROM sign_ins WHERE last < ? AND last >= ?`, failedLine));
  return lines.sort((a, b) => a.seq - b.seq).slice(-last).map(({ line }) => line);
});

/** The job with this id, or those that were started from the plan with it: one for each server of a group, which has the id of its plan. */
export const findInAudit = (file: string, id: string): readonly AuditLine[] =>
  reading<readonly AuditLine[]>(file, [], (database, version) => database.prepare(`SELECT ${jobColumns(version)} FROM jobs WHERE job = ? OR plan = ? ORDER BY seq`).all(id, id).map((row) => jobLine(row).line));

/** `nothing` is the answer for a file that was never written to. */
export function reading<T>(file: string, nothing: T, read: (database: DatabaseSync, version: number) => T): T {
  return guarded(() => {
    const database = new DatabaseSync(file, { readOnly: true, timeout: BUSY_WAIT_MS });
    try {
      // One moment for all that is read.
      database.exec('BEGIN');
      const kind = kindOf(database);
      return kind === 'empty' ? nothing : read(database, kind);
    } finally {
      // An open reader lets the side file of the log grow without an end.
      database.close();
    }
  });
}
