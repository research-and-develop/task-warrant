/** What the service tells the operator's commands. Numbers and no names: an agent with a shell can ask for it too. */
import { choice, integer, literal, object, type Schema, string, type UnknownRecord } from '../kit/schema/index.ts';

/**
 * Never changes, except that fields may be added: a newer command has to
 * understand an older service, and the other way round.
 */
export interface Summary {
  readonly status: 'open' | 'locked';
  /** When the session ends, `never`, or null while it is locked. */
  readonly until: string | null;
  /** Different agents that are connected. */
  readonly agents: number;
  readonly running: number;
  /** Told to stop, and nobody knows whether they did. */
  readonly unconfirmed: number;
  /** What the journal could not keep. */
  readonly unrecorded: number;
  /** Agents that start no job, because their share of the log is used up. A service from before the log doesn't say it. */
  readonly log_full: number;
  /** The FORMAT of the service, so that a difference can be named. */
  readonly format: number;
}

/** The same rule as for the summary. */
export interface LockAnswer {
  readonly status: 'locked';
  readonly unconfirmed: number;
}

const count = integer({ min: 0 });
const numbers = { agents: count, running: count, unconfirmed: count, unrecorded: count, log_full: count, format: count };
const moment = string({ maxLength: 40, pattern: '^[0-9A-Za-z:.-]+$', description: 'a time or "never"' });

export const summaryAnswer: Schema<Summary> = known(['status', 'until', ...Object.keys(numbers)], { log_full: 0 }, choice<Summary>('status', {
  open: object({ status: literal('open'), until: moment, ...numbers }),
  locked: object({ status: literal('locked'), until: literal(null), ...numbers }),
}));

export const lockAnswer: Schema<LockAnswer> = known(['status', 'unconfirmed'], {}, object({ status: literal('locked'), unconfirmed: count }));

/** Passes on only these fields, so that one added later disturbs nobody. `added` is what an older service means when it leaves one out. */
function known<T>(names: readonly string[], added: UnknownRecord, schema: Schema<T>): Schema<T> {
  return {
    jsonSchema: schema.jsonSchema,
    parse: (value, path) => schema.parse(typeof value === 'object' && value !== null ? { ...added, ...Object.fromEntries(Object.entries(value).filter(([name]) => names.includes(name))) } : value, path),
  };
}
