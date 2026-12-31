import type { PagePurpose } from '../core/operator/desk.ts';
import { type Answered, type Asker, type Asking, PageAttempt, type PageAttemptParts, type Step } from './page-attempt.ts';
import type { Made, Used } from './passkey.ts';

export interface Opened extends Asking {
  readonly status: 'open';
  /** Everything after this needs it. */
  readonly ticket: string;
  readonly purpose: PagePurpose;
  /** The terminal shows the same. Null when they have to be typed: the page must not say what. */
  readonly words: string | null;
  /** What a code can come from, if one is needed at all. */
  readonly app: boolean;
  readonly factor: boolean;
}

/** What the page can do. It knows no connection and no session: it answers questions that a terminal began. */
export class PageSignIn {
  readonly #parts: PageAttemptParts;
  #attempt: PageAttempt | null = null;

  constructor(parts: PageAttemptParts) {
    this.#parts = parts;
  }

  /** At most one at a time, and the newest counts. Whoever began the one before is told. */
  begin(asker: Asker): PageAttempt {
    this.#attempt?.end('replaced');
    this.#attempt = new PageAttempt(this.#parts, asker);
    return this.#attempt;
  }

  /** `none`: no terminal is asking, or not with this key. */
  open(key: string): Opened | { readonly status: 'none' | 'taken' } {
    const attempt = this.#attempt;
    const opened = attempt?.open(key) ?? 'none';
    if (attempt === null || typeof opened === 'string') return { status: typeof opened === 'string' ? opened : 'none' };
    const { app, passkeys } = this.#parts.signIn.state;
    return { status: 'open', ...opened, purpose: attempt.purpose, words: attempt.wantsWords ? null : attempt.words, app, factor: app || passkeys.length > 0, ...attempt.asking };
  }

  async answer(ticket: string, password: string, proof: string | Used, words: string): Promise<Answered> {
    return this.#of(ticket)?.answer(password, proof, words) ?? { status: 'over' };
  }

  async next(ticket: string): Promise<Step> {
    return this.#of(ticket)?.next() ?? { status: 'over' };
  }

  async made(ticket: string, made: Made): Promise<Step> {
    return this.#of(ticket)?.made(made) ?? { status: 'over' };
  }

  async used(ticket: string, used: Used): Promise<Step> {
    return this.#of(ticket)?.used(used) ?? { status: 'over' };
  }

  #of(ticket: string): PageAttempt | null {
    return this.#attempt?.isFor(ticket) === true ? this.#attempt : null;
  }
}
