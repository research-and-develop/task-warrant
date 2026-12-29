/**
 * What the operator can ask one connection to the service, and what comes back.
 * Here, because the command asks it and the service answers. Everything but
 * `set_up` needs `sign_in` on the same connection first.
 */
export type Purpose = 'unlock' | 'password' | 'second-factor';

/** What stood beside the password. `none`: the second factor is off. */
export type Factor = 'code' | 'recovery_code' | 'none';

export interface Asked {
  readonly sign_in: { readonly purpose: Purpose; readonly password: string; readonly code: string };
  /** `who`: names, or those of the last time, or everybody who has a key. `minutes` null: without an end. */
  readonly offer: { readonly who: readonly string[] | 'last' | 'all'; readonly minutes: number | null };
  /** Opens the last offer, exactly as it was. */
  readonly open: Readonly<Record<never, never>>;
  readonly set_up: { readonly password: string };
  readonly new_factor: Readonly<Record<never, never>>;
  /** The end of `set_up` and `new_factor`: first a code of the new app, then one of the new recovery codes. */
  readonly confirm_app: { readonly code: string };
  readonly confirm_recovery: { readonly code: string };
  readonly factor_off: Readonly<Record<never, never>>;
  readonly password: { readonly password: string };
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
  readonly allows: readonly { readonly operation: string; readonly targets: readonly string[] }[];
  /** A time, or `never`. */
  readonly until: string;
  /** Jobs that it stops. */
  readonly running: number;
}

export interface Answers {
  readonly sign_in: SignedIn | { readonly status: 'paused'; readonly until: string } | { readonly status: 'wrong' | 'interrupted' | 'not_saved' | 'not_set_up' | 'damaged' };
  /** An offer without agents can't be opened: it shows who could be named. `no_key`: these have none. */
  readonly offer: Offer | Over | { readonly status: 'too_many_agents' } | { readonly status: 'no_key'; readonly agents: readonly string[] };
  readonly open: { readonly status: 'open' | 'not_recorded' } | Over;
  readonly set_up: Secret | { readonly status: 'exists' | 'damaged' | 'bad_password' };
  readonly new_factor: Secret | Over;
  readonly confirm_app: { readonly status: 'recovery'; readonly codes: readonly string[] } | { readonly status: 'wrong' } | Over;
  readonly confirm_recovery: { readonly status: 'done' | 'wrong' } | Over | NotKept;
  readonly factor_off: { readonly status: 'done' } | Over | NotKept;
  readonly password: { readonly status: 'done' | 'bad_password' } | Over | NotKept;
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
