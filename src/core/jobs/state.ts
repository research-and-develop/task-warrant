import type { NotStarted, ScriptRun } from '../scripts/ended.ts';

/** Public: contracts/v1/jobs.md. */
export type JobState = { readonly status: 'running' } | { readonly status: 'cancelling' } | EndedJob;

export type EndedJob = (
  | { readonly status: 'succeeded' }
  | { readonly status: 'failed'; readonly code: FailureCode }
  | { readonly status: 'cancelled' }
) & Left;

/** What it left behind, however it ended. */
export interface Left {
  /** Null: it never began, or it was ended from outside. */
  readonly exit_code: number | null;
  readonly output: string;
  readonly errors: string;
  readonly may_still_run: boolean;
}

/** `internal`: a mistake of ours. */
export type FailureCode = 'exit_code' | 'timed_out' | 'too_much_output' | NotStarted | 'internal';

/** Why it was told to stop: somebody or a lock wanted it, or its time was over. */
export type StopReason = 'asked' | 'late';

export const isFinal = (state: JobState): state is EndedJob => state.status !== 'running' && state.status !== 'cancelling';

const NOTHING: Left = { exit_code: null, output: '', errors: '', may_still_run: false };

/**
 * `logsIn`: a command that it started on a server goes on there when the script is stopped here (tried on 2026-12-31).
 * `stop`: null when nobody told it to. Once somebody did, that is what counts, and the exit code says how far it came.
 */
export function endOf(run: ScriptRun, stop: StopReason | null, logsIn: boolean): EndedJob {
  if (run.ended === 'not_started') return stop === null ? { status: 'failed', code: run.why, ...NOTHING } : { ...stopped(stop), ...NOTHING };
  const left: Left = { exit_code: run.exitCode, output: run.output, errors: run.errors, may_still_run: !run.isAllGone || (logsIn && run.ended !== 'by_itself') };
  if (stop !== null) return { ...stopped(stop), ...left };
  switch (run.ended) {
    case 'by_itself':
      return run.exitCode === 0 ? { status: 'succeeded', ...left } : { status: 'failed', code: 'exit_code', ...left };
    case 'timed_out':
    case 'too_much_output':
      return { status: 'failed', code: run.ended, ...left };
    case 'stopped':
      return { status: 'cancelled', ...left };
  }
}

/** Nobody knows what became of it. `stop` null: it was lost by a mistake of ours. */
export const lostEnd = (stop: StopReason | null): EndedJob => ({ ...(stop === null ? { status: 'failed', code: 'internal' } as const : stopped(stop)), ...NOTHING, may_still_run: true });

const stopped = (why: StopReason) => (why === 'late' ? { status: 'failed', code: 'timed_out' } as const : { status: 'cancelled' } as const);
