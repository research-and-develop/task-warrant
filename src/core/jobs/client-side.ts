/**
 * What a client can call, and all it can be told. Public: contracts/v1/jobs.md.
 * There is no way in here to open, lock, approve or name another client.
 */
import { either, object, type Schema, string, valid } from '../../kit/schema/index.ts';
import type { Refusal } from '../policy/decide.ts';
import { scriptNameSchema, targetSchema } from '../policy/request.ts';
import type { EndedJob, JobState } from './state.ts';
import type { On, Said } from './together.ts';

export interface ClientSide {
  scripts(input: unknown): ScriptsAnswer;
  plan(input: unknown): PlanAnswer;
  run(input: unknown): RunAnswer;
  status(input: unknown): StatusAnswer;
  cancel(input: unknown): CancelAnswer;
}

/** `servers`: all that are open. `next`: null, or the name after which the next part begins. */
export type ScriptsAnswer = { readonly status: 'ok'; readonly servers: readonly string[]; readonly scripts: readonly OfferedScript[]; readonly next: string | null } | NotNow;

/** What its first lines say, and where it may run. Never its code. */
export interface OfferedScript {
  readonly script: string;
  readonly version: string;
  readonly about: string;
  /** Null: it says that it only reads. */
  readonly changes: string | null;
  /** How it gets into the target. Null: it doesn't. */
  readonly login: 'ssh' | null;
  readonly minutes: number;
  readonly secrets: readonly string[];
  /** Each as the script says it, such as `number 1 100`. */
  readonly arguments: Readonly<Record<string, string>>;
  /** `all`: every one of `servers`. */
  readonly targets: 'all' | readonly string[];
}

/** `servers`: how many, when it was asked for several. `denied` names those of the asked ones that aren't open then. */
export type PlanAnswer =
  | { readonly status: 'planned'; readonly plan_id: string; readonly expires_at: string; readonly servers?: number }
  | Refusal
  | { readonly status: 'denied'; readonly targets: readonly string[] };

/** `outdated`: another version of the script is trusted than the one that was planned. */
export type RunAnswer = JobView | GroupView | Refusal | NotFound | { readonly status: 'busy' | 'outdated' } | NotRecorded;

/** About one server of a group too, which may not have begun. */
export type StatusAnswer = JobView | NotBegun | GroupView | NotNow | NotFound;
export type CancelAnswer = JobView | GroupView | NotNow | NotFound;

interface About {
  readonly script: string;
  readonly version: string;
  readonly target: string;
}

export type JobView = JobState & About & { readonly job_id: string };

/** Nothing was done there. `waiting`: it begins when it is its turn. */
export type NotBegun = About & ({ readonly status: 'waiting' } | { readonly status: 'skipped'; readonly reason: SkipReason });

/** `denied`: not allowed any more when it was its turn. `busy`: an older version of this script was changing something there. `outdated`: another version was trusted by then. */
export type SkipReason = 'cancelled' | 'denied' | 'busy' | 'outdated' | 'not_recorded';

/** One script on several servers. */
export type GroupView = { readonly group_id: string; readonly script: string; readonly version: string; readonly servers: number } & (
  | { readonly status: 'running' | 'cancelling'; readonly ended: number; readonly running: number; readonly waiting: number }
  | { readonly status: 'ended'; readonly results: readonly GroupResult[]; readonly output: readonly Said[]; readonly errors: readonly Said[]; readonly shortened: boolean }
);

/** How it ended, without what it printed. */
export type GroupResult = { readonly on: On } & (WithoutText<EndedJob> | { readonly status: 'skipped'; readonly reason: SkipReason });
type WithoutText<T> = T extends unknown ? Omit<T, 'output' | 'errors'> : never;

type NotNow = Exclude<Refusal, { readonly status: 'denied' }>;

/** The service can't keep a record of the job, so it was not started. */
export interface NotRecorded {
  readonly status: 'unavailable';
  readonly reason: 'not_recorded';
}

/** The same for an id of somebody else, an expired one and one that never existed. */
export interface NotFound {
  readonly status: 'not_found';
}

const id = string({ maxLength: 64, pattern: '^[A-Za-z0-9_-]+$', description: 'an id exactly as it was given' });

const fromStart = object({});
const fromName = object({ after: scriptNameSchema });
/** `after` may be left out. */
export const listInput: Schema<{ readonly after: string | null }> = {
  jsonSchema: { ...fromName.jsonSchema, required: [] },
  parse: (value, path) => (fromStart.parse(value, path).ok ? valid({ after: null }) : fromName.parse(value, path)),
};
export const planInput = object({ plan_id: id });
/** A job, a whole group, or one server of a group. */
export const statusInput: Schema<OneJob | OneGroup | OneOfGroup> = either(object({ job_id: id }), object({ group_id: id }), object({ group_id: id, target: targetSchema }));
export const cancelInput: Schema<OneJob | OneGroup> = either(object({ job_id: id }), object({ group_id: id }));

interface OneJob {
  readonly job_id: string;
}
interface OneGroup {
  readonly group_id: string;
}
type OneOfGroup = OneGroup & { readonly target: string };
