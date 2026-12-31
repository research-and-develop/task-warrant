/** What the service writes down for the operator. Here, because the service writes it and others keep and show it. */
import type { Factor } from '../operator/desk.ts';
import type { Reason } from '../policy/decide.ts';
import type { End } from '../policy/end.ts';

export type JournalEntry = { readonly at: number } & JournalEvent;

export type RefusalReason = Reason | 'not-found' | 'busy' | 'log-full';

export interface JobFacts {
  readonly job: string;
  readonly client: string;
  readonly operation: string;
  readonly target: string;
}

export interface ScriptFacts {
  readonly name: string;
  readonly checksum: string;
}

/** Never holds arguments, results or anything malformed. */
export type JournalEvent =
  | { readonly type: 'session-opened'; readonly end: End; readonly warrants: readonly string[]; readonly agents: readonly string[]; readonly factor: Factor }
  | { readonly type: 'session-closed'; readonly why: 'locked' | 'ended' }
  /** Written before it is done. `not-saved`: the change before this entry was not kept after all. */
  | { readonly type: 'sign-in-changed'; readonly what: 'set-up' | 'password' | 'second-factor-new' | 'second-factor-off' | 'passkey-added' | 'passkey-removed' | 'app-removed' | 'not-saved' }
  /** The same for scripts. Before each of them agents could run something else. */
  | { readonly type: 'scripts-changed'; readonly what: 'trusted' | 'untrusted' | 'not-saved'; readonly scripts: readonly ScriptFacts[] }
  /** The last two: with the right password. */
  | { readonly type: 'sign-in-failed'; readonly reason: 'wrong-password' | 'wrong-code' | 'wrong-passkey' }
  | { readonly type: 'service-started' }
  | { readonly type: 'service-stopped' }
  /** So many could not be kept before this one. */
  | { readonly type: 'entries-lost'; readonly count: number }
  | {
      readonly type: 'refused';
      readonly client: string;
      readonly call: 'plan' | 'run' | 'status' | 'cancel' | 'operations';
      readonly reason: RefusalReason;
      readonly operation?: string;
      readonly target?: string;
    }
  | ({ readonly type: 'job-started'; readonly plan: string; readonly environment: string; readonly warrantId: string } & JobFacts)
  /** `returned`: the target gave it back, or it never got there. If not, something may still run there. */
  | ({ readonly type: 'job-ended'; readonly status: string; readonly problem: string | null; readonly returned: boolean } & JobFacts)
  /** The target gave it back after its end. */
  | ({ readonly type: 'job-returned' } & JobFacts);
