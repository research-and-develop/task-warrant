import type { OpenSession } from '../core/policy/session.ts';
import type { Warrant } from '../core/policy/warrant.ts';
import { ClientWork } from './client-work.ts';
import type { JobHistory } from './job-history.ts';
import type { Limits } from './limits.ts';
import { Turns } from './turns.ts';

/** An open session with its warrants and everything done in it. A lock drops the whole object. */
export class WorkSession {
  readonly session: OpenSession;
  #warrants: readonly Warrant[];
  readonly turns: Turns;
  readonly #limits: Limits;
  readonly #clients = new Map<string, ClientWork>();

  constructor(session: OpenSession, warrants: readonly Warrant[], limits: Limits, jobs: JobHistory) {
    this.session = session;
    // A copy: whoever opened the session can't change it afterwards by accident.
    this.#warrants = structuredClone(warrants);
    this.#limits = limits;
    this.turns = new Turns(limits, jobs);
  }

  get warrants(): readonly Warrant[] {
    return this.#warrants;
  }

  /** Another server can get this name. Whoever opened chosen ones did not mean that one. */
  close(target: string): void {
    this.#warrants = this.#warrants.map((warrant) => ({ ...warrant, allows: warrant.allows.map((one) => (one.targets === 'all' ? one : { ...one, targets: one.targets.filter((name) => name !== target) })) }));
  }

  of(client: string): ClientWork {
    const existing = this.#clients.get(client);
    if (existing !== undefined) return existing;
    const created = new ClientWork(this.#limits);
    this.#clients.set(client, created);
    return created;
  }

  /** First what waits: a place that gets free must not start anything. */
  stopAll(): void {
    this.turns.end();
    for (const { jobs } of this.#clients.values()) for (const job of jobs) job.stop();
  }
}
