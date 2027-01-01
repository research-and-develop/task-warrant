/**
 * The calls of a client from where the agent is. The service may be another
 * process, so an answer comes later, and it may be that there is none. Public:
 * contracts/v1/jobs.md.
 */
import type { CancelAnswer, PlanAnswer, RunAnswer, ScriptsAnswer, StatusAnswer } from './client-side.ts';

export interface AgentSide {
  scripts(input: unknown): Promise<ScriptsAnswer | NotReached>;
  plan(input: unknown): Promise<PlanAnswer | NotReached>;
  run(input: unknown): Promise<RunAnswer | NotReached | Unknown>;
  /** Waits for the end of it, at most as long as WAIT_MS. */
  status(input: unknown, waiter: Waiter): Promise<StatusAnswer | NotReached>;
  cancel(input: unknown): Promise<CancelAnswer | NotReached | Unknown>;
}

/** Nothing was done. */
export interface NotReached {
  readonly status: 'unavailable';
  readonly reason: NotReachedReason;
}

/** `version`: the two programs don't understand each other, because only one of them was updated. */
export type NotReachedReason = 'not_running' | 'not_accepted' | 'version' | 'too_many';

/** It was asked, and then the connection was lost: it may have been done. */
export interface Unknown {
  readonly status: 'unknown';
}

/** Somebody who may stop waiting. An AbortSignal is one. */
export interface Waiter {
  readonly aborted: boolean;
  addEventListener(type: 'abort', run: () => void, options: { readonly once: boolean }): void;
  removeEventListener(type: 'abort', run: () => void): void;
}
