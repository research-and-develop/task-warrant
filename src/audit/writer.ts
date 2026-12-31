/** The log in a file: what is kept survives a restart, a crash and a flood. */
import { DatabaseSync } from 'node:sqlite';

import type { JournalEntry } from '../core/journal/events.ts';
import { integer, object, string } from '../kit/schema/index.ts';
import { AuditProblem, MOVE_IT } from './problem.ts';
import { all, guarded, hasSignIns, inTransaction, kindOf, makeTables, one, upgrade, WITH_PASSKEYS, WITH_SCRIPTS } from './tables.ts';

export interface AuditLimits {
  /** Per client. The oldest makes room once it is old enough; until then the client starts no more. */
  readonly jobs: number;
  /** Days on which something was recorded. Nothing younger is removed. */
  readonly days: number;
  /** Per client and hour: refusals whose operation and target are kept. */
  readonly names: number;
}

export const AUDIT_LIMITS: AuditLimits = { jobs: 1_000_000, days: 90, names: 100 };

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
/** How long the first and the last entry wait for another program. Those between never do: they would hold up the lock. */
const WAIT_MS = 5_000;
const SIDE_FILE_BYTES = 4_000_000;
/** What one entry may remove besides: small steps, so that none takes long. */
const REMOVED_AT_ONCE = 20;

type Of<T extends JournalEntry['type']> = Extract<JournalEntry, { readonly type: T }>;

const number = integer({ min: 0 });
const count = object({ n: number });

const isCounted = ({ type }: JournalEntry): boolean => type === 'refused' || type === 'sign-in-failed';

const isAboutPasskeys = (entry: JournalEntry): boolean =>
  (entry.type === 'session-opened' && entry.factor === 'passkey') || (entry.type === 'sign-in-failed' && entry.reason === 'wrong-passkey') ||
  (entry.type === 'sign-in-changed' && ['passkey-added', 'passkey-removed', 'app-removed'].includes(entry.what));

/** The version that is needed to read this entry, or 0. */
const needed = (entry: JournalEntry): number => (entry.type === 'scripts-changed' ? WITH_SCRIPTS : isAboutPasskeys(entry) ? WITH_PASSKEYS : 0);

/** Fulfils the service's port for a journal. Only the process that has claimed the folder may open it. */
export class AuditLog {
  readonly #database: DatabaseSync;
  readonly #limits: AuditLimits;
  /** Jobs per client. */
  readonly #jobs: Map<string, number>;
  #seq: number;
  #day: number;
  /** The date of the last entry, in days since 1970. */
  #date: number;
  #version: number;

  constructor(database: DatabaseSync, limits: AuditLimits) {
    this.#database = database;
    this.#limits = limits;
    this.#version = one(database, count, 'SELECT user_version AS n FROM pragma_user_version').n;
    const share = object({ client: string({ maxLength: 100, pattern: '^', description: 'a client' }), n: number });
    this.#jobs = new Map(all(database, share, 'SELECT client, count(*) AS n FROM jobs GROUP BY client').map(({ client, n }) => [client, n]));
    this.#seq = one(database, count, 'SELECT max(ifnull((SELECT max(seq) FROM jobs), 0), ifnull((SELECT max(seq) FROM refusals), 0), ifnull((SELECT max(seq) FROM events), 0), ifnull((SELECT max(seq) FROM sign_ins), 0)) AS n').n;
    const [latest] = all(database, object({ day: number, date: number }), 'SELECT day, date FROM days ORDER BY day DESC LIMIT 1');
    this.#day = latest?.day ?? 0;
    this.#date = latest?.date ?? 0;
  }

  record(entry: JournalEntry): 'kept' | 'full' {
    // Counting may lose its last moments in a power cut. For all else the disk confirms first.
    this.#database.exec(`PRAGMA synchronous = ${isCounted(entry) ? 'NORMAL' : 'FULL'}`);
    // Nothing is left that waiting could hold up, and the ends that are still owed come right after it.
    if (entry.type === 'service-stopped') this.#database.exec(`PRAGMA busy_timeout = ${WAIT_MS}`);
    const makesRoom = entry.type === 'job-started' && (this.#jobs.get(entry.client) ?? 0) >= this.#limits.jobs;
    if (makesRoom && !this.#hasOldJob(entry.client)) return 'full';
    const [seq, day, date] = [this.#seq + 1, ...this.#today(entry.at)];
    inTransaction(this.#database, () => {
      if (day !== this.#day) this.#run('INSERT INTO days (day, date) VALUES (?, ?)', day, date);
      if (makesRoom) this.#run('DELETE FROM jobs WHERE seq = (SELECT min(seq) FROM jobs WHERE client = ?)', entry.client);
      this.#removeOld(day - this.#limits.days);
      // Never back: what is in there stays.
      if (needed(entry) > this.#version) this.#database.exec(`PRAGMA user_version = ${needed(entry)}`);
      this.#insert(entry, seq, day);
    });
    [this.#seq, this.#day, this.#date] = [seq, day, date];
    this.#version = Math.max(this.#version, needed(entry));
    if (entry.type === 'job-started' && !makesRoom) this.#jobs.set(entry.client, (this.#jobs.get(entry.client) ?? 0) + 1);
    return 'kept';
  }

  close(): void {
    this.#database.close();
  }

  /** Another date is one more day, however far the clock jumped, and in whichever direction. */
  #today(at: number): [day: number, date: number] {
    const date = Math.floor(at / DAY);
    return date !== this.#date ? [this.#day + 1, date] : [this.#day, this.#date];
  }

  #hasOldJob(client: string): boolean {
    return one(this.#database, count, 'SELECT count(*) AS n FROM (SELECT day FROM jobs WHERE client = ? ORDER BY seq LIMIT 1) WHERE day <= ?', client, this.#day - this.#limits.days).n > 0;
  }

  #removeOld(upTo: number): void {
    for (const table of ['refusals', 'events', 'sign_ins', 'days']) {
      this.#run(`DELETE FROM ${table} WHERE rowid IN (SELECT rowid FROM ${table} WHERE day <= ? LIMIT ${REMOVED_AT_ONCE})`, upTo);
    }
  }

  #insert(entry: JournalEntry, seq: number, day: number): void {
    switch (entry.type) {
      case 'job-started':
        this.#run(
          'INSERT INTO jobs (seq, day, job, plan, client, environment, operation, target, warrant, started) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          ...[seq, day, entry.job, entry.plan, entry.client, entry.environment, entry.operation, entry.target, entry.warrantId, entry.at],
        );
        return;
      case 'job-ended':
        // An end can be written late, after the entry that the target gave the job back.
        this.#run('UPDATE jobs SET ended = ?, status = ?, problem = ?, returned = ifnull(?, returned) WHERE job = ?', entry.at, entry.status, entry.problem, entry.returned ? entry.at : null, entry.job);
        return;
      case 'job-returned':
        this.#run('UPDATE jobs SET returned = ? WHERE job = ?', entry.at, entry.job);
        return;
      case 'refused':
        this.#countRefusal(entry, seq, day);
        return;
      case 'entries-lost':
        this.#countLost(entry, seq, day);
        return;
      case 'session-opened':
        this.#event(entry, seq, day, { end: entry.end, warrants: entry.warrants, agents: entry.agents, factor: entry.factor });
        return;
      case 'sign-in-changed':
        this.#event(entry, seq, day, { what: entry.what });
        return;
      case 'scripts-changed':
        this.#event(entry, seq, day, { what: entry.what, scripts: entry.scripts });
        return;
      case 'sign-in-failed':
        this.#run(
          `INSERT INTO sign_ins (hour, reason, seq, day, count, first, last) VALUES (?, ?, ?, ?, 1, ?, ?)
           ON CONFLICT DO UPDATE SET count = count + 1, last = excluded.last, seq = excluded.seq, day = excluded.day`,
          ...[Math.floor(entry.at / HOUR), entry.reason, seq, day, entry.at, entry.at],
        );
        return;
      case 'session-closed':
        this.#event(entry, seq, day, { why: entry.why });
        return;
      case 'service-started':
      case 'service-stopped':
        this.#event(entry, seq, day, {});
    }
  }

  /** An agent chooses the names it is refused for. Beyond the limit new ones are counted without them. */
  #countRefusal({ at, client, call, reason, operation = '', target = '' }: Of<'refused'>, seq: number, day: number): void {
    const hour = Math.floor(at / HOUR);
    const key = [client, hour, call, reason] as const;
    const isNew = operation !== '' && one(this.#database, count, 'SELECT count(*) AS n FROM refusals WHERE client = ? AND hour = ? AND call = ? AND reason = ? AND operation = ? AND target = ?', ...key, operation, target).n === 0;
    const isTooMany = isNew && one(this.#database, count, "SELECT count(*) AS n FROM refusals WHERE client = ? AND hour = ? AND operation <> ''", client, hour).n >= this.#limits.names;
    this.#run(
      `INSERT INTO refusals (client, hour, call, reason, operation, target, seq, day, count, first, last) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
       ON CONFLICT DO UPDATE SET count = count + 1, last = excluded.last, seq = excluded.seq, day = excluded.day`,
      ...[...key, ...(isTooMany ? ['', ''] : [operation, target]), seq, day, at, at],
    );
  }

  /** One entry per hour: whoever can disturb the writing must not fill the log that way. */
  #countLost({ at, count: lost }: Of<'entries-lost'>, seq: number, day: number): void {
    const hour = Math.floor(at / HOUR);
    const before = all(this.#database, object({ detail: number }), "SELECT detail ->> 'count' AS detail FROM events WHERE lost_hour = ?", hour);
    this.#run('DELETE FROM events WHERE lost_hour = ?', hour);
    const total = before.reduce((sum, { detail }) => sum + detail, lost);
    this.#run('INSERT INTO events (seq, day, at, event, detail, lost_hour) VALUES (?, ?, ?, ?, ?, ?)', seq, day, at, 'entries-lost', JSON.stringify({ count: total }), hour);
  }

  #event({ at, type }: JournalEntry, seq: number, day: number, detail: object): void {
    this.#run('INSERT INTO events (seq, day, at, event, detail) VALUES (?, ?, ?, ?, ?)', seq, day, at, type, JSON.stringify(detail));
  }

  #run(sql: string, ...values: readonly (string | number | null)[]): void {
    this.#database.prepare(sql).run(...values);
  }
}

/** Opens or makes the log and records the start. Throws an AuditProblem: without a log, no service. */
export function openAuditLog(file: string, at: number, limits: AuditLimits = AUDIT_LIMITS): AuditLog {
  return guarded(() => {
    const database = new DatabaseSync(file, { timeout: WAIT_MS });
    try {
      // Before anything is changed: it could be somebody else's.
      const kind = kindOf(database);
      // Readers don't stop the writer in this mode. Some network drives can't do it.
      const mode = one(database, object({ journal_mode: string({ maxLength: 20, pattern: '^', description: 'a mode' }) }), 'PRAGMA journal_mode = WAL').journal_mode;
      if (mode !== 'wal') throw new AuditProblem('the log needs a folder on a disk of this computer');
      if (kind === 'empty') makeTables(database);
      const check = one(database, object({ quick_check: string({ maxLength: 10_000, pattern: '^', description: 'a result' }) }), 'PRAGMA quick_check(1)').quick_check;
      if (check !== 'ok') throw new AuditProblem(`the log is damaged. ${MOVE_IT}`);
      // After the check: a damaged log is left as it is.
      if (kind !== 'empty' && !hasSignIns(kind)) upgrade(database);
      database.exec(`PRAGMA journal_size_limit = ${SIDE_FILE_BYTES}`);
      const log = new AuditLog(database, limits);
      log.record({ at, type: 'service-started' });
      database.exec('PRAGMA busy_timeout = 0');
      return log;
    } catch (error) {
      database.close();
      throw error;
    }
  });
}
