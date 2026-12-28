/**
 * What a client can call, and all it can be told. Public: contracts/v1/jobs.md.
 * There is no way in here to open, lock, approve or name another client.
 */
import { type JsonSchema, object, string } from '../../kit/schema/index.ts';
import type { Refusal } from '../policy/decide.ts';
import type { JobState } from './state.ts';

export interface ClientSide {
  operations(input: unknown): OperationsAnswer;
  plan(input: unknown): PlanAnswer;
  run(input: unknown): RunAnswer;
  status(input: unknown): JobAnswer;
  cancel(input: unknown): JobAnswer;
}

export type OperationsAnswer = { readonly status: 'ok'; readonly operations: readonly OfferedOperation[] } | NotNow;

export interface OfferedOperation {
  readonly operation: string;
  readonly targets: readonly string[];
  readonly allowed_arguments: Readonly<Record<string, readonly string[]>>;
  readonly arguments_schema: JsonSchema;
}

export type PlanAnswer = { readonly status: 'planned'; readonly plan_id: string; readonly expires_at: string } | Refusal;

export type RunAnswer = JobView | Refusal | NotFound | { readonly status: 'busy' } | NotRecorded;

export type JobAnswer = JobView | NotNow | NotFound;

export type JobView = JobState & { readonly job_id: string; readonly operation: string; readonly target: string };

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

export const noInput = object({});
export const planInput = object({ plan_id: id });
export const jobInput = object({ job_id: id });
