import type { UnknownRecord } from '../../kit/schema/index.ts';

/** Public: contracts/v1/jobs.md. */
export type JobState =
  | { readonly status: 'running' }
  | { readonly status: 'cancelling' }
  | { readonly status: 'succeeded'; readonly result: UnknownRecord }
  | { readonly status: 'failed'; readonly code: FailureCode }
  | { readonly status: 'cancelled' };

export type FailureCode = 'target_failed' | 'timed_out';

export type JobEvent =
  | { readonly type: 'finished'; readonly result: UnknownRecord }
  | { readonly type: 'failed'; readonly code: FailureCode }
  /** Somebody or something wants it to end: the client, a lock, the end of the permission. */
  | { readonly type: 'stop' }
  /** Nothing runs any more, or we no longer wait for it. */
  | { readonly type: 'stopped' };

export const isFinal = (state: JobState): boolean => state.status !== 'running' && state.status !== 'cancelling';

/** The first final state stays, and once a job is told to stop, no result counts any more. */
export function nextState(state: JobState, event: JobEvent): JobState {
  if (state.status === 'cancelling') return event.type === 'stop' ? state : { status: 'cancelled' };
  if (state.status !== 'running') return state;
  switch (event.type) {
    case 'finished':
      return { status: 'succeeded', result: event.result };
    case 'failed':
      return { status: 'failed', code: event.code };
    case 'stop':
      return { status: 'cancelling' };
    case 'stopped':
      return { status: 'cancelled' };
  }
}
