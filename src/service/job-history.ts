import type { Job, OperatorJobView } from './job.ts';

/**
 * The jobs of all sessions, for the operator. One whose script has not returned is never forgotten,
 * also when its session is long gone. Their number is limited, because each one counts against its
 * client's running jobs. One that returned and may have left something running stays longer than the others.
 */
export class JobHistory {
  readonly #max: number;
  #jobs: Job[] = [];

  constructor(max: number) {
    this.#max = max;
  }

  add(job: Job): void {
    this.#jobs.push(job);
    this.#shorten(this.#max, ({ isGone }) => isGone);
    this.#shorten(2 * this.#max, ({ returned }) => returned);
  }

  #shorten(max: number, mayGo: (job: Job) => boolean): void {
    let tooMany = this.#jobs.length - max;
    this.#jobs = this.#jobs.filter((job) => !(mayGo(job) && tooMany-- > 0));
  }

  get unreturned(): readonly Job[] {
    return this.#jobs.filter(({ returned }) => !returned);
  }

  views(): readonly OperatorJobView[] {
    return this.#jobs.map((job) => job.operatorView());
  }
}
