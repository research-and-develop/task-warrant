/**
 * What a client can call, and all it can be told. Public: contracts/v1/jobs.md.
 * There is no way in here to open, lock, approve or name another client.
 */
import { object, type Schema, string, valid } from '../../kit/schema/index.ts';
import type { Refusal } from '../policy/decide.ts';
import { scriptNameSchema } from '../policy/request.ts';
import type { JobState } from './state.ts';

export interface ClientSide {
  scripts(input: unknown): ScriptsAnswer;
  plan(input: unknown): PlanAnswer;
  run(input: unknown): RunAnswer;
  status(input: unknown): JobAnswer;
  cancel(input: unknown): JobAnswer;
}

/** `next`: null, or the name after which the next part begins. */
export type ScriptsAnswer = { readonly status: 'ok'; readonly scripts: readonly OfferedScript[]; readonly next: string | null } | NotNow;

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
  readonly targets: readonly string[];
}

export type PlanAnswer = { readonly status: 'planned'; readonly plan_id: string; readonly expires_at: string } | Refusal;

/** `outdated`: another version of the script is trusted than the one that was planned. */
export type RunAnswer = JobView | Refusal | NotFound | { readonly status: 'busy' | 'outdated' } | NotRecorded;

export type JobAnswer = JobView | NotNow | NotFound;

export type JobView = JobState & { readonly job_id: string; readonly script: string; readonly version: string; readonly target: string };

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
export const jobInput = object({ job_id: id });
