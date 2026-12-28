import type { Job, OperatorJobView } from './job.ts';

/**
 * The jobs of all sessions, for the operator. A job whose target has not
 * returned is never forgotten, also when its session is long gone: it may still
 * be doing something. Their number is limited, because each one counts against
 * its client's running jobs.
 */
export class JobHistory {
  readonly #max: number;
  #jobs: Job[] = [];

  constructor(max: number) {
    this.#max = max;
  }

  add(job: Job): void {
    this.#jobs.push(job);
    let tooMany = this.#jobs.length - this.#max;
    this.#jobs = this.#jobs.filter(({ returned }) => !(returned && tooMany-- > 0));
  }

  get unreturned(): readonly Job[] {
    return this.#jobs.filter(({ returned }) => !returned);
  }

  views(): readonly OperatorJobView[] {
    return this.#jobs.map((job) => job.operatorView());
  }
}
