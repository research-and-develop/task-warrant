export interface PaceLimit {
  /** So many at once. */
  readonly burst: number;
  /** Then so many per second. */
  readonly perSecond: number;
}

/** Counts what may still happen now. `now` is in milliseconds and must not go back. */
export class Pace {
  readonly #limit: PaceLimit;
  readonly #now: () => number;
  #left: number;
  #at: number;

  constructor(limit: PaceLimit, now: () => number) {
    this.#limit = limit;
    this.#now = now;
    this.#left = limit.burst;
    this.#at = now();
  }

  /** True when one more may happen, which is then counted. */
  take(): boolean {
    const now = this.#now();
    this.#left = Math.min(this.#limit.burst, this.#left + ((now - this.#at) / 1_000) * this.#limit.perSecond);
    this.#at = now;
    if (!(this.#left >= 1)) return false;
    this.#left -= 1;
    return true;
  }
}
