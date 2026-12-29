import type { Wrong } from './parts.ts';
import { pauseAfter } from './pause.ts';
import { countsOf, type SealedFile } from './sealed-file.ts';

interface Clock {
  wall(): number;
  elapsed(): number;
}

/** What went wrong since the last sign-in, and the pause that follows from it. */
export class Wrongs {
  readonly #clock: Clock;
  #pausedUntil = 0;
  #counted: Wrong = { passwords: 0, codes: 0, passkeys: 0 };

  constructor(clock: Clock, file: SealedFile | null) {
    this.#clock = clock;
    if (file === null) return;
    // The clock may have been set meanwhile: never longer than the pause was.
    const left = Math.min(Math.max(file.paused_until - clock.wall(), 0), pauseAfter(file.wrong_codes));
    this.#pausedUntil = clock.elapsed() + left;
    // Whoever restarts the service must not take this warning away.
    this.#counted = { passwords: 0, codes: file.wrong_codes, passkeys: countsOf(file).wrong_passkeys };
  }

  /** When codes count again, by the clock of the computer, or null when they do now. */
  get pausedUntil(): number | null {
    const left = this.#pausedUntil - this.#clock.elapsed();
    return left > 0 ? Math.ceil(this.#clock.wall() + left) : null;
  }

  password(): void {
    this.#counted = { ...this.#counted, passwords: this.#counted.passwords + 1 };
  }

  /** What the file has to say from now on. */
  code(file: SealedFile): ReturnType<typeof countsOf> {
    const wrong_codes = file.wrong_codes + 1;
    const pause = pauseAfter(wrong_codes);
    this.#counted = { ...this.#counted, codes: this.#counted.codes + 1 };
    this.#pausedUntil = this.#clock.elapsed() + pause;
    return { ...countsOf(file), wrong_codes, paused_until: pause === 0 ? 0 : Math.ceil(this.#clock.wall() + pause) };
  }

  /** No pause: nobody can guess one. */
  passkey(file: SealedFile): ReturnType<typeof countsOf> {
    this.#counted = { ...this.#counted, passkeys: this.#counted.passkeys + 1 };
    const counts = countsOf(file);
    return { ...counts, wrong_passkeys: counts.wrong_passkeys + 1 };
  }

  /** Somebody signed in: they are told, and then it begins anew. */
  told(): Wrong {
    const counted = this.#counted;
    this.#pausedUntil = 0;
    this.#counted = { passwords: 0, codes: 0, passkeys: 0 };
    return counted;
  }
}

