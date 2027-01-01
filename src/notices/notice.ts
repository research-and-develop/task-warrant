/** What a person should hear of. Data and no text, so that a channel to the outside can leave out names. Public as `twarrant notices --json`: contracts/v1/notices.md. */
import type { Factor } from '../core/operator/desk.ts';

/** `at` is the last one of what is counted, and `first` the first one. */
interface Sum {
  readonly count: number;
  readonly first: string;
}

export type Notice = { readonly at: string; readonly important: boolean } & (
  | { readonly kind: 'session_opened'; readonly until: string; readonly agents: readonly string[] | null; readonly factor: Factor | null }
  | { readonly kind: 'session_closed'; readonly why: 'locked' | 'ended' }
  | { readonly kind: 'sign_in_changed'; readonly what: string }
  | { readonly kind: 'scripts_changed'; readonly what: 'trusted' | 'untrusted' | 'not_saved'; readonly scripts: readonly string[] }
  | { readonly kind: 'servers_changed'; readonly what: string; readonly servers: readonly string[]; readonly secret: string | null }
  | { readonly kind: 'backup_changed'; readonly what: 'on' | 'off' | 'restored' | 'not_saved' }
  | { readonly kind: 'secret_ending'; readonly secret: string; readonly servers: readonly string[]; readonly ends: string; readonly days: number }
  | ({ readonly kind: 'sign_in_failed'; readonly reason: 'wrong_password' | 'wrong_code' | 'wrong_passkey' } & Sum)
  /** `at` is when it started again. */
  | { readonly kind: 'service_killed' }
  | ({ readonly kind: 'entries_lost' } & Sum)
  /** This agent gets no jobs any more. */
  | ({ readonly kind: 'log_full'; readonly client: string } & Sum)
  | ({ readonly kind: 'refused'; readonly client: string; readonly reasons: readonly string[] } & Sum)
  | ({ readonly kind: 'refused_by_many'; readonly clients: number } & Sum)
  /** Jobs that ended, and whose targets have not confirmed it a minute later. */
  | ({ readonly kind: 'unconfirmed'; readonly client: string } & Sum)
  | { readonly kind: 'log_missing' | 'log_unreadable' | 'log_replaced' }
);

/** Two about the same: one that counts for both, or the newer one. */
export function together(one: Notice, other: Notice): Notice {
  const [older, newer] = one.at <= other.at ? [one, other] : [other, one];
  if (!('count' in older) || !('count' in newer)) return newer;
  const sum = { count: older.count + newer.count, first: older.first <= newer.first ? older.first : newer.first };
  if (older.kind === 'refused' && newer.kind === 'refused') return { ...newer, ...sum, reasons: [...new Set([...older.reasons, ...newer.reasons])] };
  return { ...newer, ...sum };
}
