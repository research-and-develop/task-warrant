import { Pace, type PaceLimit } from '../wire/index.ts';

export interface QuotaLimits {
  readonly pace: PaceLimit;
  readonly callsInProgress: number;
}

/** What one name may ask for, over all its connections. */
export class Quota {
  readonly #max: number;
  readonly #pace: Pace;
  #inProgress = 0;

  constructor({ pace, callsInProgress }: QuotaLimits, now: () => number) {
    this.#max = callsInProgress;
    this.#pace = new Pace(pace, now);
  }

  /** True when one more call may begin. Then `leave` must follow. */
  enter(): boolean {
    if (this.#inProgress >= this.#max || !this.#pace.take()) return false;
    this.#inProgress += 1;
    return true;
  }

  leave(): void {
    this.#inProgress -= 1;
  }
}
