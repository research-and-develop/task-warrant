/** What the service writes down for the operator. Here, because the service writes it and others keep and show it. */
import type { Factor } from '../operator/desk.ts';
import type { Reason } from '../policy/decide.ts';
import type { End } from '../policy/end.ts';

export type JournalEntry = { readonly at: number } & JournalEvent;

export type RefusalReason = Reason | 'not-found' | 'busy' | 'outdated' | 'log-full';

export interface JobFacts {
  readonly job: string;
  readonly client: string;
  readonly script: string;
  readonly checksum: string;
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
  /** The same for servers and their secrets, by name only. `secret` null: it is about the server itself. */
  | { readonly type: 'servers-changed'; readonly what: 'added' | 'changed' | 'removed' | 'secret-set' | 'secret-end' | 'secret-removed' | 'not-saved'; readonly servers: readonly string[]; readonly secret: string | null }
  /** The backup of the servers. `restored`: everything was replaced by what was in one. */
  | { readonly type: 'backup-changed'; readonly what: 'on' | 'off' | 'restored' | 'not-saved' }
  /** In so many days, which is 0 on the last day. Only while a session is open. */
  | { readonly type: 'secret-ending'; readonly secret: string; readonly servers: readonly string[]; readonly ends: string; readonly days: number }
  /** The last two: with the right password. */
  | { readonly type: 'sign-in-failed'; readonly reason: 'wrong-password' | 'wrong-code' | 'wrong-passkey' }
  | { readonly type: 'service-started' }
  | { readonly type: 'service-stopped' }
  /** So many could not be kept before this one. */
  | { readonly type: 'entries-lost'; readonly count: number }
  | {
      readonly type: 'refused';
      readonly client: string;
      readonly call: 'plan' | 'run' | 'status' | 'cancel' | 'scripts';
      readonly reason: RefusalReason;
      readonly script?: string;
      readonly target?: string;
    }
  | ({ readonly type: 'job-started'; readonly plan: string; readonly environment: string; readonly warrantId: string } & JobFacts)
  /** `returned`: nothing of it runs any more. `exitCode` null: there is none, or nobody knows it. */
  | ({ readonly type: 'job-ended'; readonly status: string; readonly problem: string | null; readonly exitCode: number | null; readonly returned: boolean } & JobFacts)
  /** It took longer than anybody waited, but now nothing of it runs any more. */
  | ({ readonly type: 'job-returned' } & JobFacts);
