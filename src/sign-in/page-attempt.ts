/** One sign-in on the page, for one connection and one purpose, from the link up to a new passkey. */
import { randomBytes } from 'node:crypto';

import type { PagePurpose } from '../core/operator/desk.ts';
import { ALGORITHMS, isUsedBy, keyMade, type Made, type PublicKey, type Used } from './passkey.ts';
import type { Attempt, Changed, Grant, SignInParts } from './parts.ts';
import type { SignIn } from './sign-in.ts';
import { within } from './timed.ts';
import { isSameWords, twoWords } from './words.ts';

export type SignedInAttempt = Extract<Attempt, { readonly status: 'signed_in' }>;
export type WhyOver = Exclude<Attempt['status'], 'signed_in' | 'paused'> | 'replaced' | 'too_late' | 'over';

/** What the page has to know to ask for a passkey, and for one that is new. */
export interface Asking {
  readonly challenge: string;
  readonly ids: readonly string[];
}

export type Answered =
  | { readonly status: 'signed_in' | 'over' | 'busy' | 'other_words' }
  | { readonly status: 'wrong'; readonly challenge: string }
  | { readonly status: 'paused'; readonly challenge: string; readonly until: string };

export type Making = { readonly status: 'make'; readonly name: string; readonly user: string; readonly algorithms: readonly number[] } & Asking;
export type Step = { readonly status: 'waiting' | 'over' } | Making | { readonly status: 'use' | 'wrong'; readonly challenge: string } | { readonly status: Changed };

/** Whoever began it. */
export interface Asker {
  readonly purpose: PagePurpose;
  /** Gets the grant at once, not when it asks next. */
  signedIn(attempt: SignedInAttempt): void;
}

/** What the terminal wants, and how it is written down. */
export interface NewPasskey {
  readonly name: string;
  /** What it is called in the place that keeps it. */
  readonly label: string;
  /** Right before it is written, and can stop that. */
  record(): boolean;
  /** Right after it, also when nobody asks any more how it went. */
  ended(changed: Changed): void;
}

export interface PageAttemptParts {
  readonly signIn: SignIn;
  readonly clock: SignInParts['clock'];
  readonly origin: string;
}

const MINUTE = 60_000;
/** To come back from another window, and to look for the password. */
const TO_SIGN_IN_MS = 2 * MINUTE;
/** A passkey can be on a phone or a key that has to be found first. */
const TO_CHANGE_MS = 10 * MINUTE;
const TRIES = 3;
/** Shorter than anybody waits for an answer. */
export const WAIT_MS = 20_000;

const newChallenge = (): string => randomBytes(32).toString('base64url');

export class PageAttempt {
  /** Belongs in the link, and is handed only to the one who began. So a page that has it was opened for this attempt. */
  readonly key = randomBytes(16).toString('base64url');
  /** For the person, who compares or types them: a page that a program opened for itself has others. */
  readonly words = twoWords();
  readonly #parts: PageAttemptParts;
  readonly #asker: Asker;
  readonly #ticket = randomBytes(32).toString('base64url');
  readonly #signedIn = Promise.withResolvers<SignedInAttempt | WhyOver>();
  readonly #making = Promise.withResolvers<Making | 'over'>();
  readonly #changed = Promise.withResolvers<Changed | 'not_usable'>();
  #challenge = newChallenge();
  #tries = 0;
  #isBusy = false;
  /** It is being written: only that says now how it went. */
  #isSaving = false;
  #hasTicket = false;
  #isOver = false;
  #grant: Grant | null = null;
  #asked: NewPasskey | null = null;
  #made: PublicKey | null = null;
  #until = Number.POSITIVE_INFINITY;
  #stopTimer: () => void;
  readonly #forgetLock: () => void;

  constructor(parts: PageAttemptParts, asker: Asker) {
    this.#parts = parts;
    this.#asker = asker;
    this.#stopTimer = this.#endAfter(TO_SIGN_IN_MS);
    this.#forgetLock = parts.signIn.whenLocked(() => {
      this.end('interrupted');
    });
  }

  /** Also by the clock: on Linux the time of a timer stands still while a laptop sleeps. */
  get isOver(): boolean {
    if (this.#parts.clock.wall() >= this.#until) this.end('too_late');
    return this.#isOver;
  }

  /** For the one who began it. */
  signedIn(): Promise<SignedInAttempt | WhyOver | 'waiting'> {
    return within(this.#signedIn.promise, WAIT_MS, this.#parts.clock);
  }

  changed(): Promise<Changed | 'not_usable' | 'waiting'> {
    return within(this.#changed.promise, WAIT_MS, this.#parts.clock);
  }

  end(why: WhyOver): void {
    if (this.#isOver) return;
    this.#isOver = true;
    this.#stopTimer();
    this.#forgetLock();
    // Each only the first time: what was settled before stays.
    this.#signedIn.resolve(why);
    this.#making.resolve('over');
    if (!this.#isSaving) this.#changed.resolve('over');
  }

  /** The ticket, once. Another key learns and disturbs nothing. `taken`: another page came first with this one. */
  open(key: string): { readonly ticket: string } | 'none' | 'taken' {
    if (this.isOver || key !== this.key) return 'none';
    if (this.#hasTicket) return 'taken';
    this.#hasTicket = true;
    return { ticket: this.#ticket };
  }

  isFor(ticket: string): boolean {
    return !this.isOver && this.#hasTicket && ticket === this.#ticket;
  }

  get asking(): Asking {
    return { challenge: this.#challenge, ids: this.#parts.signIn.state.passkeys };
  }

  get purpose(): PagePurpose {
    return this.#asker.purpose;
  }

  /** For whatever changes how somebody signs in: a program can open a page of its own, but can't put its words into your terminal. */
  get wantsWords(): boolean {
    return this.#asker.purpose !== 'unlock';
  }

  /** `other_words`: nothing else was looked at, and nothing is used up. */
  async answer(password: string, proof: string | Used, words: string): Promise<Answered> {
    if (this.#isBusy) return { status: 'busy' };
    if (this.#isOver || this.#grant !== null) return { status: 'over' };
    if (this.wantsWords && !isSameWords(words, this.words)) return { status: 'other_words' };
    this.#isBusy = true;
    try {
      const expected = this.#question();
      const attempt = await this.#parts.signIn.attempt(this.#asker.purpose, password, typeof proof === 'string' ? proof : { used: proof, expected }, () => !this.#isOver);
      if (attempt.status === 'signed_in') return { status: this.#take(attempt) ? 'signed_in' : 'over' };
      if (attempt.status === 'paused') return { status: 'paused', until: new Date(attempt.until).toISOString(), challenge: this.#challenge };
      if (attempt.status === 'wrong') return this.#wrong();
      this.end(attempt.status);
      return { status: 'over' };
    } finally {
      this.#isBusy = false;
    }
  }

  /** Called once the asker has seen what a new passkey changes. */
  make(wanted: NewPasskey): boolean {
    if (this.isOver || this.#grant === null || this.#asked !== null) return false;
    this.#asked = wanted;
    // The user is a new one each time, or this passkey would replace an earlier one in the same place.
    this.#making.resolve({ status: 'make', name: wanted.label, user: randomBytes(16).toString('base64url'), algorithms: Object.keys(ALGORITHMS).map(Number), ...this.asking });
    return true;
  }

  /** For the page, which asks again while it gets `waiting`. */
  async next(): Promise<Step> {
    const making = await within(this.#making.promise, WAIT_MS, this.#parts.clock);
    return typeof making === 'string' ? { status: making } : { ...making, challenge: this.#challenge };
  }

  /** It isn't kept yet: first it has to show that it works. */
  made(made: Made): Step {
    if (this.#asked === null || this.#isOver || this.#made !== null) return { status: 'over' };
    this.#made = keyMade(made, this.#question());
    if (this.#made !== null) return { status: 'use', challenge: this.#challenge };
    return this.#wrong();
  }

  async used(used: Used): Promise<Step> {
    const [made, asked, grant] = [this.#made, this.#asked, this.#grant];
    if (made === null || asked === null || grant === null || this.#isOver || this.#isSaving) return { status: 'over' };
    if (!isUsedBy(made, used, this.#question())) return this.#wrong();
    this.#isSaving = true;
    const changed = await this.#parts.signIn.addPasskey(grant, { ...made, name: asked.name }, () => asked.record());
    asked.ended(changed);
    this.#changed.resolve(changed);
    this.end('over');
    return { status: changed };
  }

  /** The question as it was, and another one for the next answer. So each counts once, right or wrong. */
  #question(): { readonly challenge: string; readonly origin: string } {
    const challenge = this.#challenge;
    this.#challenge = newChallenge();
    return { challenge, origin: this.#parts.origin };
  }

  #wrong(): { readonly status: 'wrong'; readonly challenge: string } | { readonly status: 'over' } {
    this.#tries += 1;
    if (this.#tries < TRIES) return { status: 'wrong', challenge: this.#challenge };
    this.#changed.resolve('not_usable');
    this.end('wrong');
    return { status: 'over' };
  }

  #take(attempt: SignedInAttempt): boolean {
    if (this.#isOver) {
      this.#parts.signIn.drop(attempt.grant);
      return false;
    }
    this.#grant = attempt.grant;
    this.#tries = 0;
    this.#asker.signedIn(attempt);
    this.#signedIn.resolve(attempt);
    this.#stopTimer();
    if (this.#asker.purpose === 'passkey') this.#stopTimer = this.#endAfter(TO_CHANGE_MS);
    // Nothing more to do here. The grant goes on without it.
    else this.end('over');
    return true;
  }

  #endAfter(ms: number): () => void {
    this.#until = this.#parts.clock.wall() + ms;
    return this.#parts.clock.after(ms, () => {
      this.end('too_late');
    });
  }
}
