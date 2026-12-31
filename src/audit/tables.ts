/** The tables of the log. They are ours alone; what is public is `twarrant audit --json`. */
import type { DatabaseSync } from 'node:sqlite';

import { integer, object, type Schema } from '../kit/schema/index.ts';
import { asProblem, AuditProblem, MOVE_IT } from './problem.ts';

/** "TWAL", so that another program's file is never taken for a log. */
const APPLICATION = 0x5457_414c;
/** Version 2 counts wrong sign-ins, 3 and 4 have words about passkeys and scripts, 5 says which version of a script ran, and how it ended, and 6 has words about servers. */
const VERSION = 6;

/**
 * `seq` is one running number over all tables: the order, whatever the clock says.
 * `day` counts the days on which something was recorded: the age, whatever the
 * clock says. Names that were not given or not kept are ''.
 */
const TABLES = `
  CREATE TABLE jobs (
    seq INTEGER PRIMARY KEY, day INTEGER NOT NULL, job TEXT NOT NULL UNIQUE, plan TEXT NOT NULL,
    client TEXT NOT NULL, environment TEXT NOT NULL, operation TEXT NOT NULL, target TEXT NOT NULL, warrant TEXT NOT NULL,
    started INTEGER NOT NULL, ended INTEGER, status TEXT, problem TEXT, returned INTEGER, checksum TEXT, exit_code INTEGER
  ) STRICT;
  CREATE INDEX jobs_plan ON jobs (plan);
  CREATE INDEX jobs_client ON jobs (client, seq);
  CREATE INDEX jobs_unconfirmed ON jobs (seq) WHERE returned IS NULL;
  CREATE TABLE refusals (
    client TEXT NOT NULL, hour INTEGER NOT NULL, call TEXT NOT NULL, reason TEXT NOT NULL, operation TEXT NOT NULL, target TEXT NOT NULL,
    seq INTEGER NOT NULL, day INTEGER NOT NULL, count INTEGER NOT NULL, first INTEGER NOT NULL, last INTEGER NOT NULL,
    PRIMARY KEY (client, hour, call, reason, operation, target)
  ) STRICT;
  CREATE UNIQUE INDEX refusals_seq ON refusals (seq);
  CREATE INDEX refusals_day ON refusals (day);
  CREATE TABLE events (
    seq INTEGER PRIMARY KEY, day INTEGER NOT NULL, at INTEGER NOT NULL, event TEXT NOT NULL, detail TEXT NOT NULL,
    lost_hour INTEGER UNIQUE
  ) STRICT;
  CREATE INDEX events_day ON events (day);
  CREATE TABLE days (day INTEGER PRIMARY KEY, date INTEGER NOT NULL) STRICT;
`;

/** New in version 2: wrong attempts to sign in, counted, because any program can make as many as it likes. */
const SIGN_INS = `
  CREATE TABLE sign_ins (
    hour INTEGER NOT NULL, reason TEXT NOT NULL,
    seq INTEGER NOT NULL, day INTEGER NOT NULL, count INTEGER NOT NULL, first INTEGER NOT NULL, last INTEGER NOT NULL,
    PRIMARY KEY (hour, reason)
  ) STRICT;
`;

/** All or none: a start that is killed here must not leave half a log. */
export function makeTables(database: DatabaseSync): void {
  inTransaction(database, () => {
    database.exec(TABLES);
    database.exec(SIGN_INS);
    database.exec(`PRAGMA application_id = ${APPLICATION}`);
    database.exec(`PRAGMA user_version = ${VERSION}`);
  });
}

/** New in version 5. Null in all that is older. */
const SCRIPT_COLUMNS = `
  ALTER TABLE jobs ADD COLUMN checksum TEXT;
  ALTER TABLE jobs ADD COLUMN exit_code INTEGER;
`;

export const isOld = (version: number): boolean => version < VERSION;

/** Brings an older log to our version, whole or not at all. */
export function upgrade(database: DatabaseSync, from: number): void {
  inTransaction(database, () => {
    if (!hasSignIns(from)) database.exec(SIGN_INS);
    if (!hasChecksums(from)) database.exec(SCRIPT_COLUMNS);
    database.exec(`PRAGMA user_version = ${VERSION}`);
  });
}

const counted = object({ n: integer({ min: Number.MIN_SAFE_INTEGER }) });

/** The version of a log, or `empty` for a file that was never written to. An older one can still be read. Anything else that isn't ours is refused. */
export function kindOf(database: DatabaseSync): 'empty' | number {
  const { n: tables } = one(database, counted, 'SELECT count(*) AS n FROM sqlite_schema');
  if (tables === 0) return 'empty';
  const { n: application } = one(database, counted, 'SELECT application_id AS n FROM pragma_application_id');
  if (application !== APPLICATION) throw new AuditProblem(`the file of the log is something else. ${MOVE_IT}`);
  const { n: version } = one(database, counted, 'SELECT user_version AS n FROM pragma_user_version');
  if (version < 1 || version > VERSION) throw new AuditProblem(`the log was written by another version of TaskWarrant (${version}, this one knows ${VERSION})`);
  return version;
}

/** `operation` is the name of a script. Before there were scripts it was something else, and no version of it is known. */
export const jobColumns = (version: number): string => `seq, job, plan, client, environment, operation, target, warrant, started, ended, status, problem, returned, ${hasChecksums(version) ? 'checksum, exit_code' : 'NULL AS checksum, NULL AS exit_code'}`;

/** Since then a job says which version of a script ran. */
const hasChecksums = (version: number): boolean => version >= 5;

/** Since then wrong attempts to sign in are counted. */
export const hasSignIns = (version: number): boolean => version >= 2;

type Value = string | number | null;

/** Every row is checked: the file can have been changed by any program of the account. */
export function all<T>(database: DatabaseSync, schema: Schema<T>, sql: string, ...values: readonly Value[]): readonly T[] {
  return database.prepare(sql).all(...values).map((row) => checked(schema, row));
}

export function one<T>(database: DatabaseSync, schema: Schema<T>, sql: string, ...values: readonly Value[]): T {
  return checked(schema, database.prepare(sql).get(...values));
}

export function checked<T>(schema: Schema<T>, row: unknown): T {
  const parsed = schema.parse(row);
  if (!parsed.ok) throw new AuditProblem(`the log holds something that TaskWarrant didn't write. ${MOVE_IT}`);
  return parsed.value;
}

export function inTransaction(database: DatabaseSync, run: () => void): void {
  database.exec('BEGIN IMMEDIATE');
  try {
    run();
    database.exec('COMMIT');
  } catch (error) {
    if (database.isTransaction) database.exec('ROLLBACK');
    throw error;
  }
}

/** Errors of SQLite come out as an AuditProblem. */
export function guarded<T>(run: () => T): T {
  try {
    return run();
  } catch (error) {
    throw asProblem(error);
  }
}
