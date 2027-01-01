/**
 * The plans and jobs of one client in one session. Ids are looked up only in
 * here, so an id of another client or an earlier session is simply not found.
 */
import type { Request } from '../core/policy/request.ts';
import type { Group, GroupAsked } from './group.ts';
import type { Job } from './job.ts';
import type { Limits } from './limits.ts';

export interface Plan {
  readonly id: string;
  readonly request: Request | GroupAsked;
  /** Of the version that it was planned with. */
  readonly checksum: string;
  /** After this it can't be started. Once it was, it lives as long as its job. */
  readonly expiresAt: number;
  /** What came of it. */
  begun: Job | Group | null;
}

export class ClientWork {
  readonly #limits: Limits;
  readonly #plans = new Map<string, Plan>();
  readonly #jobs = new Map<string, Job>();
  readonly #groups = new Map<string, Group>();

  constructor(limits: Limits) {
    this.#limits = limits;
  }

  get jobs(): readonly Job[] {
    return [...this.#jobs.values(), ...[...this.#groups.values()].flatMap(({ jobs }) => jobs)];
  }

  /** Also one that belongs to a group. */
  job(id: string): Job | undefined {
    return this.#jobs.get(id) ?? this.jobs.find((job) => job.id === id);
  }

  group(id: string): Group | undefined {
    return this.#groups.get(id);
  }

  /** The plan, if it was started or still can be. */
  plan(id: string, now: number): Plan | undefined {
    const plan = this.#plans.get(id);
    return plan !== undefined && (plan.begun !== null || now < plan.expiresAt) ? plan : undefined;
  }

  addPlan(plan: Plan): void {
    const waiting = [...this.#plans.values()].filter(({ begun }) => begun === null);
    const [oldest] = waiting;
    if (oldest !== undefined && waiting.length >= this.#limits.storedPlans) this.#plans.delete(oldest.id);
    this.#plans.set(plan.id, plan);
  }

  addJob(plan: Plan, job: Job): void {
    if (this.#jobs.size >= this.#limits.storedJobs) this.#forgetOldestJob();
    plan.begun = job;
    this.#jobs.set(job.id, job);
  }

  /** False: too many of them have not ended yet. */
  addGroup(plan: Plan, group: Group): boolean {
    if (this.#groups.size >= this.#limits.storedGroups) {
      const oldest = [...this.#groups.values()].find(({ hasEnded }) => hasEnded);
      if (oldest === undefined) return false;
      this.#groups.delete(oldest.id);
      this.#plans.delete(oldest.id);
    }
    plan.begun = group;
    this.#groups.set(group.id, group);
    return true;
  }

  /** There is always one that has returned: fewer may run than may be stored, and that was checked first. */
  #forgetOldestJob(): void {
    const oldest = [...this.#jobs.values()].find((job) => job.returned);
    if (oldest === undefined) return;
    this.#jobs.delete(oldest.id);
    for (const plan of this.#plans.values()) if (plan.begun === oldest) this.#plans.delete(plan.id);
  }
}
