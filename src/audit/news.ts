/** What is new in the log since the last look, for whoever tells a person. A look reads little and lets go of the file, so it can be repeated all the time. */
import type { DatabaseSync } from 'node:sqlite';

import { integer, object, string } from '../kit/schema/index.ts';
import { EVENT_COLUMNS, eventLine, type EventLine, FAILED_COLUMNS, failedLine, type Numbered, time, utc, word } from './lines.ts';
import { reading } from './reader.ts';
import { all, hasSignIns, one } from './tables.ts';
import { AUDIT_LIMITS } from './writer.ts';

/** An event that stands where it stood before, as long as it is the same log. */
export interface Anchor {
  readonly seq: number;
  readonly at: number;
  readonly day: number;
}

export interface NewsQuestion {
  /** Only what has a higher running number. A counted row gets a new one whenever it grows. */
  readonly after: number;
  /** And only what happened at this moment or later. */
  readonly since: number;
  readonly anchor: Anchor | null;
}

/** All refusals of one agent within one hour, also those from before the question. Whether its share of the log is full stands apart. */
export interface RefusalSum {
  readonly seq: number;
  readonly client: string;
  readonly isFull: boolean;
  readonly count: number;
  readonly first: string;
  readonly last: string;
  readonly reasons: readonly string[];
}

/** It ended, and its target hasn't given it back. */
export interface Unconfirmed {
  readonly seq: number;
  readonly client: string;
  readonly ended: number;
}

export interface News {
  /** False: another log lies there now, and nothing else in here counts. */
  readonly isSame: boolean;
  /** The highest running number: the next look begins after it. */
  readonly last: number;
  readonly anchor: Anchor | null;
  readonly events: readonly Numbered<EventLine>[];
  /** Starts of a service whose predecessor had not stopped. */
  readonly afterKill: ReadonlySet<number>;
  readonly refusals: readonly RefusalSum[];
  /** All there are, not only new ones: the end of a job gets no running number of its own. */
  readonly unconfirmed: readonly Unconfirmed[];
}

/** The newest. No agent can cause so many events. Refusals have no limit: one agent's many would hide those of the others. */
const MOST = 5_000;
const MOST_JOBS = 1_000;

const number = integer({ min: 0 });
const text = string({ maxLength: 2_000, pattern: '^', description: 'a text' });
const anchorRow = object({ seq: number, at: time, day: number });
const numberRow = object({ seq: number });
const sumRow = object({ seq: number, client: text, isFull: number, count: number, first: time, last: time, reasons: text });
const unconfirmedRow = object({ seq: number, client: text, ended: time });

/** Null: nothing was ever written there. */
export const readNews = (file: string, { after, since, anchor }: NewsQuestion): News | null => reading<News | null>(file, null, (database, version) => {
  const events = database.prepare(`SELECT ${EVENT_COLUMNS} FROM events WHERE seq > ? AND at >= ? ORDER BY seq DESC LIMIT ${MOST}`).all(after, since).map(eventLine);
  const failed = hasSignIns(version) ? database.prepare(`SELECT ${FAILED_COLUMNS} FROM sign_ins WHERE seq > ? AND last >= ? ORDER BY seq DESC LIMIT ${MOST}`).all(after, since).map(failedLine) : [];
  const last = lastOf(database, version);
  return {
    isSame: last >= after && (anchor === null || isThere(database, anchor)),
    last,
    anchor: all(database, anchorRow, 'SELECT seq, at, day FROM events WHERE lost_hour IS NULL ORDER BY seq DESC LIMIT 1')[0] ?? null,
    events: [...events, ...failed],
    afterKill: startsAfterKill(database, after),
    refusals: refusalsOf(database, after, since),
    unconfirmed: all(database, unconfirmedRow, `SELECT seq, client, ended FROM jobs WHERE returned IS NULL AND ended IS NOT NULL ORDER BY seq DESC LIMIT ${MOST_JOBS}`),
  };
});

/** The newest unlock, or null. */
export const lastUnlock = (file: string): Numbered<EventLine> | null => reading<Numbered<EventLine> | null>(file, null, (database) => {
  const [row] = database.prepare(`SELECT ${EVENT_COLUMNS} FROM events WHERE event = 'session-opened' ORDER BY seq DESC LIMIT 1`).all();
  return row === undefined ? null : eventLine(row);
});

function lastOf(database: DatabaseSync, version: number): number {
  const tables = ['jobs', 'refusals', 'events', ...(hasSignIns(version) ? ['sign_ins'] : [])];
  return Math.max(...tables.map((table) => one(database, numberRow, `SELECT ifnull(max(seq), 0) AS seq FROM ${table}`).seq));
}

/** An old event is removed one day, and that makes no other log of it. */
function isThere(database: DatabaseSync, { seq, at, day }: Anchor): boolean {
  const [row] = all(database, anchorRow, 'SELECT seq, at, day FROM events WHERE seq = ?', seq);
  if (row !== undefined) return row.at === at;
  return one(database, object({ day: number }), 'SELECT ifnull(max(day), 0) AS day FROM days').day - day >= AUDIT_LIMITS.days;
}

function startsAfterKill(database: DatabaseSync, after: number): ReadonlySet<number> {
  const rows = all(
    ...[database, numberRow],
    `SELECT seq FROM events AS start WHERE seq > ? AND event = 'service-started' AND 'service-started' =
       (SELECT event FROM events AS before WHERE before.seq < start.seq AND before.event IN ('service-started', 'service-stopped') ORDER BY before.seq DESC LIMIT 1)`,
    after,
  );
  return new Set(rows.map(({ seq }) => seq));
}

function refusalsOf(database: DatabaseSync, after: number, since: number): readonly RefusalSum[] {
  const rows = all(
    ...[database, sumRow],
    `SELECT client, reason = 'log-full' AS isFull, sum(count) AS count, min(first) AS first, max(last) AS last, max(seq) AS seq, group_concat(DISTINCT reason) AS reasons FROM refusals
     WHERE (client, hour) IN (SELECT client, hour FROM refusals WHERE seq > ? AND last >= ?) GROUP BY client, hour, isFull HAVING max(seq) > ?`,
    ...[after, since, after],
  );
  return rows.map(({ isFull, first, last, reasons, ...row }) => ({ ...row, isFull: isFull === 1, first: utc(first), last: utc(last), reasons: reasons.split(',').map(word) }));
}
