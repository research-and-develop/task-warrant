import type { ScriptFile } from '../scripts/script.ts';
import type { AskedBackup, BackupAnswer, Copy } from '../backup/asked.ts';
import type { Ending } from '../servers/ends.ts';
import type { AskedServer, ServerAnswer } from '../servers/asked.ts';

/**
 * What the operator can ask one connection to the service, and what comes back.
 * Here, because the command asks it and the service answers. Everything but
 * `set_up` needs `sign_in` on the same connection first.
 */
export type Purpose = 'unlock' | 'password' | 'second-factor' | 'trust' | 'servers';

/** To add a passkey takes a sign-in on the page: whoever hands one in has to be the one who typed the password. */
export type PagePurpose = Purpose | 'passkey';

/** What stood beside the password. `none`: the second factor is off. */
export type Factor = 'code' | 'recovery_code' | 'passkey' | 'none';

export interface Asked {
  readonly sign_in: { readonly purpose: Purpose; readonly password: string; readonly code: string };
  /** `who`: names, or those of the last time, or everybody who has a key. `minutes` null: without an end. */
  readonly offer: {
    readonly who: readonly string[] | 'last' | 'all';
    readonly minutes: number | null;
    /** Null: every script that is trusted, also one that is trusted later. */
    readonly only: readonly string[] | null;
    /** Only those that say that they only read. */
    readonly read_only: boolean;
    /** Null: every server, also one that is added later. Otherwise names and patterns, which stand for those that there are now. */
    readonly on: readonly string[] | null;
  };
  /** Opens the last offer, exactly as it was. */
  readonly open: Readonly<Record<never, never>>;
  readonly set_up: { readonly password: string };
  readonly new_factor: Readonly<Record<never, never>>;
  /** The end of `set_up` and `new_factor`: first a code of the new app, then one of the new recovery codes. */
  readonly confirm_app: { readonly code: string };
  readonly confirm_recovery: { readonly code: string };
  readonly factor_off: Readonly<Record<never, never>>;
  readonly password: { readonly password: string };
  /** Begins a sign-in on the page, instead of `sign_in`. A newer one ends it. */
  readonly page: { readonly purpose: PagePurpose };
  /** Waits for the end of it, but not for long: whoever gets `waiting` asks again. */
  readonly page_result: Readonly<Record<never, never>>;
  /** After a sign-in on the page for it: that page makes a passkey now. */
  readonly passkey: { readonly name: string };
  readonly passkey_result: Readonly<Record<never, never>>;
  readonly factors: Readonly<Record<never, never>>;
  /** The name of a passkey, or `app`. */
  readonly remove_factor: { readonly name: string };
  /** One script that somebody has read. `was`: the checksum of the version that it was compared with, null for a new one. `anew`: they know that the list is damaged, and that this begins another one. */
  readonly script: { readonly anew: boolean; readonly was: string | null; readonly text: string; readonly files: readonly ScriptFile[] };
  /** All that were handed in, at once. */
  readonly trust: Readonly<Record<never, never>>;
  readonly untrust: { readonly names: readonly string[] };
  readonly server: AskedServer;
  /** After a sign-in for servers too. */
  readonly backup: AskedBackup;
}

/** `over`: nobody is signed in here any more. A lock, a newer sign-in or too much time came in between. */
type Over = { readonly status: 'over' };
type NotKept = { readonly status: 'not_recorded' | 'not_saved' };
type Secret = { readonly status: 'secret'; readonly secret: string };

export interface SignedIn {
  readonly status: 'signed_in';
  readonly factor: Factor;
  readonly recovery_left: number;
  /** Since the last sign-in, or the start of the service. */
  readonly wrong_passwords: number;
  /** Each together with the right password. */
  readonly wrong_codes: number;
  readonly wrong_passkeys: number;
  /** What a change takes back. */
  readonly session: 'open' | 'locked';
  readonly running: number;
}

export interface Offer {
  readonly status: 'offer';
  readonly environment: string;
  readonly agents: readonly string[];
  /** Those of them that no unlock was for before. */
  readonly added: readonly string[];
  /** They have a key and stay closed: those that an unlock was for before, and those that none was for. */
  readonly closed: readonly string[];
  readonly fresh: readonly string[];
  /** So many more stay closed. Whoever can make keys must not fill the screen with them. */
  readonly more: number;
  /** Servers, those of the vault included. Cut short, with how many more, but only when all are open. */
  readonly targets: readonly string[];
  readonly more_targets: number;
  /** Null: every server opens. Otherwise so many stay closed. */
  readonly closed_targets: number | null;
  /** Secrets that a script here wants and no server has. Empty as long as there is no server. */
  readonly missing: readonly string[];
  /** Secrets that end soon or have ended, the first of them, with how many more. It warns, and closes nothing. */
  readonly ending: readonly (Ending & { readonly more_servers: number })[];
  readonly more_ending: number;
  /** So many for which nobody said an end. */
  readonly without_end: number;
  /** There are servers, and nothing would bring them back. */
  readonly no_backup: boolean;
  /** Null: every trusted script, also later ones. Otherwise those of the names that open. */
  readonly only: readonly string[] | null;
  readonly read_only: boolean;
  /** How many open now, and which of them change something, with how many more. */
  readonly scripts: number;
  readonly changing: readonly string[];
  readonly more_changing: number;
  /** So many stay closed because they change something. */
  readonly held: number;
  /** Trusted scripts are missing here, because their copies or the list of them can't be read. */
  readonly is_damaged: boolean;
  /** A time, or `never`. */
  readonly until: string;
  /** Jobs that it stops, with those that wait for their turn. */
  readonly running: number;
}

type NotSignedIn = { readonly status: 'wrong' | 'interrupted' | 'not_saved' | 'not_set_up' | 'damaged' };
type Waiting = { readonly status: 'waiting' };

export interface Factors {
  readonly status: 'factors';
  readonly app: boolean;
  /** `added` is a time. */
  readonly passkeys: readonly { readonly name: string; readonly added: string }[];
  readonly recovery_left: number;
}

export interface Answers {
  readonly sign_in: SignedIn | { readonly status: 'paused'; readonly until: string } | NotSignedIn;
  /** An offer without agents can't be opened: it shows who could be named. `no_key`: these have none. `not_trusted`: there are no such scripts. `no_server`: these fit none. */
  readonly offer: Offer | Over | { readonly status: 'too_many_agents' } | { readonly status: 'no_key'; readonly agents: readonly string[] } | { readonly status: 'not_trusted' | 'no_server'; readonly names: readonly string[] } | { readonly status: 'vault_damaged' | 'vault_newer' };
  readonly open: { readonly status: 'open'; readonly copy: Copy | null } | { readonly status: 'not_recorded' | 'vault_damaged' | 'vault_newer' } | Over;
  readonly set_up: Secret | { readonly status: 'exists' | 'damaged' | 'bad_password' };
  readonly new_factor: Secret | Over;
  readonly confirm_app: { readonly status: 'recovery'; readonly codes: readonly string[] } | { readonly status: 'wrong' } | Over;
  readonly confirm_recovery: { readonly status: 'done' | 'wrong' } | Over | NotKept;
  readonly factor_off: { readonly status: 'done' } | Over | NotKept;
  readonly password: { readonly status: 'done' | 'bad_password' } | Over | NotKept;
  /** The address works once, for one page, and that shows the same words. `no_page`: this service has none. */
  readonly page: { readonly status: 'page'; readonly address: string; readonly words: string } | { readonly status: 'no_page' | 'not_set_up' | 'damaged' };
  /** `replaced`: somebody began another one. `too_late`: nobody came in time. */
  readonly page_result: SignedIn | Waiting | NotSignedIn | Over | { readonly status: 'replaced' | 'too_late' };
  readonly passkey: Waiting | Over | { readonly status: 'bad_name' | 'name_taken' | 'too_many' | 'no_factor' };
  readonly passkey_result: Waiting | { readonly status: 'done' | 'not_usable' } | Over | NotKept;
  readonly factors: Factors | Over;
  /** `other_version`: another one counts than the one it was compared with. */
  readonly script: { readonly status: 'taken' | 'bad_script' | 'other_version' | 'list_damaged' | 'too_many' } | Over;
  /** `open_for`: agents that can run one of them from now on, without another unlock. */
  readonly trust: { readonly status: 'done'; readonly open_for: readonly string[]; readonly missing: readonly string[] } | { readonly status: 'nothing' } | Over | NotKept;
  readonly untrust: { readonly status: 'done' | 'unknown' } | Over | NotKept;
  readonly server: ServerAnswer | Over | NotKept;
  readonly backup: BackupAnswer | Over | NotKept;
  /** `last`: without it the password alone would be enough, and that is `factor_off`. `no_recovery`: the app can't go without a code left. */
  readonly remove_factor: { readonly status: 'done' | 'unknown' | 'last' | 'no_recovery' } | Over | NotKept;
}

export type DeskCall = keyof Asked;

export type OperatorDesk = { readonly [C in DeskCall]: (input: Asked[C]) => Promise<Answers[C]> };

/** In characters. The password alone protects the file of the sign-in, and later the vault. */
export const MIN_PASSWORD = 15;
export const MAX_PASSWORD = 256;
/** For one unlock, all of which are shown before it. */
export const MAX_AGENTS = 100;
/** Ten years. Much later a date can't be written any more. */
export const MAX_MINUTES = 10 * 365 * 24 * 60;

/** What a passkey may be called. Never `app`: that is the other factor. */
export const PASSKEY_NAME = /^[a-z0-9][a-z0-9-]{0,31}$/;
export const isPasskeyName = (name: string): boolean => PASSKEY_NAME.test(name) && name !== APP;
export const APP = 'app';
export const MAX_PASSKEYS = 20;
