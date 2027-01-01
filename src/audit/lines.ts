/** What the log says to the outside. Public: contracts/v1/audit.md. */
import type { ScriptFacts } from '../core/journal/events.ts';
import type { Factor } from '../core/operator/desk.ts';
import { parseJson } from '../kit/json/index.ts';
import { anything, choice, integer, list, literal, object, oneOf, orNull, type Schema, string } from '../kit/schema/index.ts';
import { checked } from './tables.ts';

/** Times are written as contracts/v1/audit.md says: UTC with three decimals. */
export interface JobLine {
  readonly kind: 'job';
  readonly job_id: string;
  readonly plan_id: string;
  readonly client: string;
  readonly environment: string;
  readonly script: string;
  /** Of the version that ran. Null in entries from before there were scripts. */
  readonly checksum: string | null;
  readonly target: string;
  readonly warrant: string;
  readonly started: string;
  readonly ended: string | null;
  /** `no_end_recorded`: it runs, or its service was killed, or its end could not be written. */
  readonly status: 'succeeded' | 'failed' | 'cancelled' | 'no_end_recorded';
  readonly problem: string | null;
  /** Null: there is none, or nobody knows it. */
  readonly exit_code: number | null;
  /** When the target gave it back. Null: something may still run there. */
  readonly returned: string | null;
}

export interface RefusalLine {
  readonly kind: 'refusal';
  readonly client: string;
  readonly call: string;
  readonly reason: string;
  /** Null when none was given, or when the client asked for too many different ones. */
  readonly script: string | null;
  readonly target: string | null;
  readonly count: number;
  readonly first: string;
  readonly last: string;
}

/** `days`: so many were left then. */
export interface Ended {
  readonly secret: string;
  readonly servers: readonly string[];
  readonly ends: string;
  readonly days: number;
}

export type EventLine = { readonly kind: 'event'; readonly at: string } & (
  | { readonly event: 'service_started' | 'service_stopped' }
  | { readonly event: 'session_opened'; readonly until: string; readonly warrants: readonly string[]; readonly agents: readonly string[] | null; readonly factor: Factor | null }
  | { readonly event: 'sign_in_changed'; readonly what: string }
  | { readonly event: 'scripts_changed'; readonly what: 'trusted' | 'untrusted' | 'not_saved'; readonly scripts: readonly ScriptFacts[] }
  /** `secret` null: it is about the server itself. */
  | { readonly event: 'servers_changed'; readonly what: string; readonly servers: readonly string[]; readonly secret: string | null }
  | { readonly event: 'backup_changed'; readonly what: 'on' | 'off' | 'restored' | 'not_saved' }
  | ({ readonly event: 'secret_ending' } & Ended)
  /** Counted per hour. `at` is the last one. */
  | { readonly event: 'sign_in_failed'; readonly reason: 'wrong_password' | 'wrong_code' | 'wrong_passkey'; readonly count: number; readonly first: string }
  | { readonly event: 'session_closed'; readonly why: 'locked' | 'ended' }
  | { readonly event: 'entries_lost'; readonly count: number }
);

export type AuditLine = JobLine | RefusalLine | EventLine;

/** The last moment that a date can hold. */
export const time = integer({ min: 0, max: 8_640_000_000_000_000 });
const number = integer({ min: 0 });
const text = string({ maxLength: 200, pattern: '^', description: 'a text' });

export const utc = (at: number): string => new Date(at).toISOString();
const utcOrNull = (at: number | null): string | null => (at === null ? null : utc(at));
/** Our own words have "-" inside and "_" outside, like all public ones. */
export const word = (own: string): string => own.replaceAll('-', '_');
const nameOrNull = (name: string): string | null => (name === '' ? null : name);

export interface Numbered<L extends AuditLine = AuditLine> {
  readonly seq: number;
  readonly line: L;
}

const jobRow = object({
  seq: number, job: text, plan: text, client: text, environment: text, operation: text, target: text, warrant: text,
  started: time, ended: orNull(time), status: orNull(oneOf('succeeded', 'failed', 'cancelled')), problem: orNull(text), returned: orNull(time),
  checksum: orNull(text), exit_code: orNull(integer({ min: Number.MIN_SAFE_INTEGER })),
});

export function jobLine(row: unknown): Numbered {
  const { seq, job, plan, client, environment, operation, checksum, target, warrant, started, ended, status, problem, exit_code, returned } = checked(jobRow, row);
  const line: JobLine = {
    ...{ kind: 'job', job_id: job, plan_id: plan, client, environment, script: operation, checksum, target, warrant },
    ...{ started: utc(started), ended: utcOrNull(ended), status: status ?? 'no_end_recorded', problem: problem === null ? null : word(problem), exit_code, returned: utcOrNull(returned) },
  };
  return { seq, line };
}

const refusalRow = object({ seq: number, client: text, call: text, reason: text, operation: text, target: text, count: number, first: time, last: time });
export const REFUSAL_COLUMNS = 'seq, client, call, reason, operation, target, count, first, last';

export function refusalLine(row: unknown): Numbered {
  const { seq, client, call, reason, operation, target, count, first, last } = checked(refusalRow, row);
  return { seq, line: { kind: 'refusal', client, call, reason: word(reason), script: nameOrNull(operation), target: nameOrNull(target), count, first: utc(first), last: utc(last) } };
}

const MAX_DETAIL = 1_000_000;
const eventRow = object({ seq: number, at: time, event: text, detail: string({ maxLength: MAX_DETAIL, pattern: '^', description: 'the details' }) });
export const EVENT_COLUMNS = 'seq, at, event, detail';

const end: Schema<number | 'never'> = { jsonSchema: {}, parse: (value, path) => (value === 'never' ? literal('never').parse(value, path) : time.parse(value, path)) };

type Said =
  | { readonly event: 'service-started' | 'service-stopped' }
  | { readonly event: 'session-opened'; readonly detail: { readonly end: number | 'never'; readonly warrants: readonly string[]; readonly agents: readonly string[] | null; readonly factor: Factor | null } }
  | { readonly event: 'sign-in-changed'; readonly detail: { readonly what: string } }
  | { readonly event: 'scripts-changed'; readonly detail: { readonly what: 'trusted' | 'untrusted' | 'not-saved'; readonly scripts: readonly ScriptFacts[] } }
  | { readonly event: 'servers-changed'; readonly detail: { readonly what: string; readonly servers: readonly string[]; readonly secret: string | null } }
  | { readonly event: 'backup-changed'; readonly detail: { readonly what: 'on' | 'off' | 'restored' | 'not-saved' } }
  | { readonly event: 'secret-ending'; readonly detail: Ended }
  | { readonly event: 'session-closed'; readonly detail: { readonly why: 'locked' | 'ended' } }
  | { readonly event: 'entries-lost'; readonly detail: { readonly count: number } };

const texts = list(text, { maxItems: 100_000 });
const openedNow = object({ end, warrants: texts, agents: orNull(texts), factor: orNull(oneOf('code', 'recovery_code', 'passkey', 'none')) });
/** Version 1 of the log knew neither the agents nor the factor. */
const opened: typeof openedNow = { ...openedNow, parse: (value, path) => openedNow.parse(typeof value === 'object' ? { agents: null, factor: null, ...value } : value, path) };

const said = choice<Said>('event', {
  'service-started': object({ event: literal('service-started'), detail: anything() }),
  'service-stopped': object({ event: literal('service-stopped'), detail: anything() }),
  'session-opened': object({ event: literal('session-opened'), detail: opened }),
  'sign-in-changed': object({ event: literal('sign-in-changed'), detail: object({ what: oneOf('set-up', 'password', 'second-factor-new', 'second-factor-off', 'passkey-added', 'passkey-removed', 'app-removed', 'not-saved') }) }),
  'scripts-changed': object({ event: literal('scripts-changed'), detail: object({ what: oneOf('trusted', 'untrusted', 'not-saved'), scripts: list(object({ name: text, checksum: text }), { maxItems: 1_000 }) }) }),
  'servers-changed': object({ event: literal('servers-changed'), detail: object({ what: oneOf('added', 'changed', 'removed', 'secret-set', 'secret-end', 'secret-removed', 'not-saved'), servers: list(text, { maxItems: 1_000 }), secret: orNull(text) }) }),
  'backup-changed': object({ event: literal('backup-changed'), detail: object({ what: oneOf('on', 'off', 'restored', 'not-saved') }) }),
  'secret-ending': object({ event: literal('secret-ending'), detail: object({ secret: text, servers: list(text, { maxItems: 1_000 }), ends: text, days: integer({ min: -4_000_000, max: 100 }) }) }),
  'session-closed': object({ event: literal('session-closed'), detail: object({ why: oneOf('locked', 'ended') }) }),
  'entries-lost': object({ event: literal('entries-lost'), detail: object({ count: number }) }),
});

export function eventLine(row: unknown): Numbered<EventLine> {
  const { seq, at, event, detail } = checked(eventRow, row);
  const json = parseJson(detail, { maxLength: MAX_DETAIL, maxDepth: 4 });
  const it = checked(said, { event, detail: json.ok ? json.value : null });
  const start = { kind: 'event', at: utc(at) } as const;
  switch (it.event) {
    case 'service-started':
      return { seq, line: { ...start, event: 'service_started' } };
    case 'service-stopped':
      return { seq, line: { ...start, event: 'service_stopped' } };
    case 'session-opened':
      return { seq, line: { ...start, event: 'session_opened', until: it.detail.end === 'never' ? 'never' : utc(it.detail.end), warrants: it.detail.warrants, agents: it.detail.agents, factor: it.detail.factor } };
    case 'sign-in-changed':
      return { seq, line: { ...start, event: 'sign_in_changed', what: word(it.detail.what) } };
    case 'scripts-changed':
      return { seq, line: { ...start, event: 'scripts_changed', what: it.detail.what === 'not-saved' ? 'not_saved' : it.detail.what, scripts: it.detail.scripts } };
    case 'servers-changed':
      return { seq, line: { ...start, event: 'servers_changed', what: word(it.detail.what), servers: it.detail.servers, secret: it.detail.secret } };
    case 'backup-changed':
      return { seq, line: { ...start, event: 'backup_changed', what: it.detail.what === 'not-saved' ? 'not_saved' : it.detail.what } };
    case 'secret-ending':
      return { seq, line: { ...start, event: 'secret_ending', ...it.detail } };
    case 'session-closed':
      return { seq, line: { ...start, event: 'session_closed', why: it.detail.why } };
    case 'entries-lost':
      return { seq, line: { ...start, event: 'entries_lost', count: it.detail.count } };
  }
}

const failedRow = object({ seq: number, reason: oneOf('wrong-password', 'wrong-code', 'wrong-passkey'), count: number, first: time, last: time });
const FAILED = { 'wrong-password': 'wrong_password', 'wrong-code': 'wrong_code', 'wrong-passkey': 'wrong_passkey' } as const;
export const FAILED_COLUMNS = 'seq, reason, count, first, last';

export function failedLine(row: unknown): Numbered<EventLine> {
  const { seq, reason, count, first, last } = checked(failedRow, row);
  return { seq, line: { kind: 'event', at: utc(last), event: 'sign_in_failed', reason: FAILED[reason], count, first: utc(first) } };
}
