/** What the service tells the operator's commands. No names: an agent with a shell can ask for it too. */
import { targetSchema } from '../core/policy/request.ts';
import { MAX_SERVERS, type ServerFacts } from '../core/servers/server.ts';
import type { Copy } from '../core/backup/asked.ts';
import { copy } from './backup-words.ts';
import { serverFacts } from './server-words.ts';
import { choice, integer, list, literal, object, oneOf, orNull, type Schema, string, type UnknownRecord } from '../kit/schema/index.ts';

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
  /** Servers of groups where nothing has begun yet. */
  readonly waiting: number;
  /** Told to stop, and nobody knows whether they did. */
  readonly unconfirmed: number;
  /** What the journal could not keep. */
  readonly unrecorded: number;
  /** Agents that start no job, because their share of the log is used up. A service from before the log doesn't say it. */
  readonly log_full: number;
  /** `unknown`: a service from before there was one. */
  readonly sign_in: 'none' | 'ready' | 'damaged' | 'unknown';
  readonly second_factor: 'on' | 'off';
  /** Whether a code from an authenticator app counts, as it always did before there were passkeys. */
  readonly app: 'on' | 'off';
  /** Whether somebody can sign in on a page. `unknown`: a service from before there was one, whose sign-in has other words. */
  readonly page: 'on' | 'off' | 'unknown';
  /** The FORMAT of the service, so that a difference can be named. */
  readonly format: number;
}

/** The same rule as for the summary. */
export interface LockAnswer {
  readonly status: 'locked';
  readonly unconfirmed: number;
}

/** The servers while a session is open: agents see most of it too. While it is locked nobody can read them. `next`: there are more after this name. `copy`: the newest for the backup, if there is one. */
export type ServersAnswer = { readonly status: 'locked' } | { readonly status: 'open'; readonly servers: readonly ServerFacts[]; readonly next: string | null; readonly copy: Copy | null };

/** `after`: the last name of the part before. */
export const serversInput = object({ after: orNull(targetSchema) });
export const serversAnswer: Schema<ServersAnswer> = choice<ServersAnswer>('status', { locked: object({ status: literal('locked') }), open: object({ status: literal('open'), servers: list(serverFacts, { maxItems: MAX_SERVERS }), next: orNull(targetSchema), copy: orNull(copy) }) });

const count = integer({ min: 0 });
const about = { agents: count, running: count, waiting: count, unconfirmed: count, unrecorded: count, log_full: count, format: count, sign_in: oneOf('none', 'ready', 'damaged', 'unknown'), second_factor: oneOf('on', 'off'), app: oneOf('on', 'off'), page: oneOf('on', 'off', 'unknown') };
const moment = string({ maxLength: 40, pattern: '^[0-9A-Za-z:.-]+$', description: 'a time or "never"' });

export const summaryAnswer: Schema<Summary> = known(['status', 'until', ...Object.keys(about)], { waiting: 0, log_full: 0, sign_in: 'unknown', second_factor: 'off', app: 'on', page: 'unknown' }, choice<Summary>('status', {
  open: object({ status: literal('open'), until: moment, ...about }),
  locked: object({ status: literal('locked'), until: literal(null), ...about }),
}));

export const lockAnswer: Schema<LockAnswer> = known(['status', 'unconfirmed'], {}, object({ status: literal('locked'), unconfirmed: count }));

/** Passes on only these fields, so that one added later disturbs nobody. `added` is what an older service means when it leaves one out. */
function known<T>(names: readonly string[], added: UnknownRecord, schema: Schema<T>): Schema<T> {
  return {
    jsonSchema: schema.jsonSchema,
    parse: (value, path) => schema.parse(typeof value === 'object' && value !== null ? { ...added, ...Object.fromEntries(Object.entries(value).filter(([name]) => names.includes(name))) } : value, path),
  };
}
