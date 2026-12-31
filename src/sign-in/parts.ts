/** What the sign-in needs, and what it says. */
import type { Factor, PagePurpose } from '../core/operator/desk.ts';
import type { WrongProof } from './judge.ts';
import type { HardSettings } from './password.ts';

export interface SignInParts {
  /** Null: there is no file. */
  readonly stored: Uint8Array | null;
  /** False when it could not be kept, and then the old file is still there. */
  readonly store: (bytes: Uint8Array) => Promise<boolean>;
  readonly clock: {
    /** The clock of the computer, which people set: an authenticator goes by the same time. */
    wall(): number;
    /** Goes on whatever happens to that one. */
    elapsed(): number;
    after(ms: number, run: () => void): () => void;
  };
  readonly onWrong: (reason: 'wrong-password' | WrongProof) => void;
  readonly settings?: HardSettings;
}

/** That somebody signed in, for one purpose. Only the object itself counts, so it can't be sent or copied. */
export interface Grant {
  readonly purpose: PagePurpose | 'set-up';
}

const MINUTE = 60_000;
/** A new phone takes time. */
export const LASTS: Readonly<Record<Grant['purpose'], number>> = { unlock: 2 * MINUTE, password: 10 * MINUTE, 'second-factor': 10 * MINUTE, passkey: 10 * MINUTE, trust: 10 * MINUTE, 'set-up': 10 * MINUTE };

export interface Wrong {
  readonly passwords: number;
  readonly codes: number;
  readonly passkeys: number;
}

export type Attempt =
  | { readonly status: 'signed_in'; readonly grant: Grant; readonly factor: Factor; readonly recoveryLeft: number; readonly wrong: Wrong }
  | { readonly status: 'paused'; readonly until: number }
  | { readonly status: 'wrong' | 'interrupted' | 'not_saved' | 'not_set_up' | 'damaged' };

/** `over`: whoever asks isn't signed in any more. */
export type Changed = 'done' | 'over' | 'not_recorded' | 'not_saved';
