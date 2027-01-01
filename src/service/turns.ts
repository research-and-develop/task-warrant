import type { Group } from './group.ts';
import type { JobHistory } from './job-history.ts';
import type { Limits } from './limits.ts';

/** Whose turn it is among the groups of one session. Whenever a place is free, the next server of the oldest group begins that may have one. */
export class Turns {
  readonly #limits: Limits;
  readonly #jobs: JobHistory;
  readonly #groups: { readonly client: string; readonly group: Group }[] = [];
  #isBusy = false;
  #isOver = false;

  constructor(limits: Limits, jobs: JobHistory) {
    this.#limits = limits;
    this.#jobs = jobs;
  }

  add(client: string, group: Group): void {
    this.#groups.push({ client, group });
    this.go();
  }

  /** Beginning one can lead back here, or end the session. */
  go(): void {
    if (this.#isBusy) return;
    this.#isBusy = true;
    try {
      for (let next = this.#next(); next !== undefined && !this.#isOver; next = this.#next()) next.group.next();
    } finally {
      this.#isBusy = false;
    }
  }

  /** What waits never begins. */
  end(): void {
    this.#isOver = true;
    this.skip(() => true);
  }

  /** The same for some of them. */
  skip(which: (script: string, target: string) => boolean): void {
    for (const { group } of this.#groups) group.skip(this.#isOver ? 'cancelled' : 'denied', (target) => which(group.asked.script, target));
  }

  get waiting(): number {
    return this.#groups.reduce((sum, { group }) => sum + group.waiting.length, 0);
  }

  #next() {
    for (const [index, { group }] of [...this.#groups.entries()].reverse()) if (group.hasEnded) this.#groups.splice(index, 1);
    const { unreturned } = this.#jobs;
    const { runningJobs, runningInGroups, runningInAll } = this.#limits;
    // As many places stay free for single jobs in all as for one client. Groups would take each place again at once.
    if (unreturned.length >= runningInAll - (runningJobs - runningInGroups)) return undefined;
    return this.#groups.find(({ client, group }) => {
      const theirs = unreturned.filter(({ facts }) => facts.client === client);
      return group.waiting.length > 0 && theirs.length < runningJobs && theirs.filter(({ isInGroup }) => isInGroup).length < runningInGroups;
    });
  }
}
