import type { OpenSession } from '../core/policy/session.ts';
import type { Warrant } from '../core/policy/warrant.ts';
import { ClientWork } from './client-work.ts';
import type { Limits } from './limits.ts';

/** An open session with its warrants and everything done in it. A lock drops the whole object. */
export class WorkSession {
  readonly session: OpenSession;
  readonly warrants: readonly Warrant[];
  readonly #limits: Limits;
  readonly #clients = new Map<string, ClientWork>();

  constructor(session: OpenSession, warrants: readonly Warrant[], limits: Limits) {
    this.session = session;
    // A copy: whoever opened the session can't change it afterwards by accident.
    this.warrants = structuredClone(warrants);
    this.#limits = limits;
  }

  of(client: string): ClientWork {
    const existing = this.#clients.get(client);
    if (existing !== undefined) return existing;
    const created = new ClientWork(this.#limits);
    this.#clients.set(client, created);
    return created;
  }

  stopAll(): void {
    for (const { jobs } of this.#clients.values()) for (const job of jobs) job.stop();
  }
}
