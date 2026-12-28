/** What the service needs from outside. Whoever creates it passes these in. */
import type { Permit, Reason } from '../core/policy/decide.ts';
import type { End } from '../core/policy/end.ts';
import type { UnknownRecord } from '../kit/schema/index.ts';

/** Port: runs one permitted operation. `problem` is a safe word for the operator. */
export interface BrokerPort {
  execute(permit: Permit, signal: AbortSignal): Promise<{ readonly ok: true; readonly result: UnknownRecord } | { readonly ok: false; readonly problem: string }>;
}

/** Port: the parts of the machine that a test replaces. */
export interface Runtime {
  /** Milliseconds since 1970 in UTC, by the clock that people can set. */
  now(): number;
  /** Milliseconds since any fixed moment. Goes on when the clock is changed. */
  elapsed(): number;
  /** Unique and not guessable. */
  newId(): string;
  /** Calls `run` once after `ms`, at most 2^31-1. The returned function cancels that. */
  after(ms: number, run: () => void): () => void;
}

/**
 * Port: keeps what happened, for the operator. Throws when it can't, and has kept
 * it when it returns: a promise, which could still fail, is not accepted.
 */
export interface Journal {
  record(entry: JournalEntry): undefined;
}

export type JournalEntry = { readonly at: number } & JournalEvent;

/** Never holds arguments, results or anything malformed. */
export type JournalEvent =
  | { readonly type: 'session-opened'; readonly end: End; readonly warrants: readonly string[] }
  | { readonly type: 'session-closed'; readonly why: 'locked' | 'ended' }
  | {
      readonly type: 'refused';
      readonly client: string;
      readonly call: 'plan' | 'run' | 'status' | 'cancel' | 'operations';
      readonly reason: Reason | 'not-found' | 'busy';
      readonly operation?: string;
      readonly target?: string;
    }
  | ({ readonly type: 'job-started'; readonly warrantId: string } & JobFacts)
  | ({ readonly type: 'job-ended'; readonly status: string; readonly problem: string | null } & JobFacts)
  /** The adapter didn't confirm in time that it stopped: something may still run on the target. */
  | ({ readonly type: 'cleanup-unconfirmed' } & JobFacts);

export interface JobFacts {
  readonly job: string;
  readonly client: string;
  readonly operation: string;
  readonly target: string;
}
