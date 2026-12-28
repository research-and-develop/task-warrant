/**
 * The plans and jobs of one client in one session. Ids are looked up only in
 * here, so an id of another client or an earlier session is simply not found.
 */
import type { Request } from '../core/policy/request.ts';
import type { Job } from './job.ts';
import type { Limits } from './limits.ts';

export interface Plan {
  readonly id: string;
  readonly request: Request;
  /** After this it can't be started. Once it was, it lives as long as its job. */
  readonly expiresAt: number;
  job: Job | null;
}

export class ClientWork {
  readonly #limits: Limits;
  readonly #plans = new Map<string, Plan>();
  readonly #jobs = new Map<string, Job>();

  constructor(limits: Limits) {
    this.#limits = limits;
  }

  get jobs(): readonly Job[] {
    return [...this.#jobs.values()];
  }

  get isBusy(): boolean {
    return this.jobs.filter((job) => !job.returned).length >= this.#limits.runningJobs;
  }

  job(id: string): Job | undefined {
    return this.#jobs.get(id);
  }

  /** The plan, if it was started or still can be. */
  plan(id: string, now: number): Plan | undefined {
    const plan = this.#plans.get(id);
    return plan !== undefined && (plan.job !== null || now < plan.expiresAt) ? plan : undefined;
  }

  addPlan(plan: Plan): void {
    const waiting = [...this.#plans.values()].filter(({ job }) => job === null);
    const [oldest] = waiting;
    if (oldest !== undefined && waiting.length >= this.#limits.storedPlans) this.#plans.delete(oldest.id);
    this.#plans.set(plan.id, plan);
  }

  addJob(plan: Plan, job: Job): void {
    if (this.#jobs.size >= this.#limits.storedJobs) this.#forgetOldestJob();
    plan.job = job;
    this.#jobs.set(job.id, job);
  }

  /** There is always one that has returned: fewer may run than may be stored, and `isBusy` came first. */
  #forgetOldestJob(): void {
    const oldest = this.jobs.find((job) => job.returned);
    if (oldest === undefined) return;
    this.#jobs.delete(oldest.id);
    for (const plan of this.#plans.values()) if (plan.job === oldest) this.#plans.delete(plan.id);
  }
}
