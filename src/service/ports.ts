/** What the service needs from outside. Whoever creates it passes these in. */
import type { JournalEntry } from '../core/journal/events.ts';
import type { Permit } from '../core/policy/decide.ts';
import type { ScriptRun } from '../core/scripts/ended.ts';

/** Port: runs one permitted script. `problem` is a safe word for the operator. */
export interface BrokerPort {
  execute(permit: Permit, signal: AbortSignal): Promise<{ readonly ok: true; readonly run: ScriptRun } | { readonly ok: false; readonly problem: 'not-permitted' | 'runner-failed' }>;
}

/** Port: the parts of the machine that a test replaces. */
export interface Runtime {
  /** Milliseconds since 1970 in UTC, by the clock that people can set. */
  now(): number;
  /** Milliseconds since any fixed moment. Goes on when the clock is changed. */
  elapsed(): number;
  /** Unique and not guessable. */
  newId(): string;
  /** Calls `run` once after `ms`, at most 2^31-1. The returned function cancels that. `isIdle`: no process has to stay alive for it. */
  after(ms: number, run: () => void, isIdle?: boolean): () => void;
}

/**
 * Port: keeps what happened, for the operator. Throws when it can't, and has kept
 * it when it returns: a promise, which could still fail, is not accepted. `full`
 * is only for the start of a job: its client has used up its share, and nothing
 * was kept.
 */
export interface Journal {
  record(entry: JournalEntry): 'kept' | 'full';
}
