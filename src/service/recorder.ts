import type { Journal, JournalEntry, JournalEvent } from './ports.ts';

/** A journal in memory that forgets the oldest entries. Lost when the process ends. */
export class MemoryJournal implements Journal {
  readonly #max: number;
  #entries: JournalEntry[] = [];

  constructor(max: number) {
    this.#max = max;
  }

  record(entry: JournalEntry): undefined {
    this.#entries.push(entry);
    if (this.#entries.length > this.#max) this.#entries.shift();
  }

  entries(): readonly JournalEntry[] {
    return [...this.#entries];
  }
}

/** The two ways to record: what may not start unrecorded, and what must go on regardless. */
export class Recorder {
  readonly #journal: Journal;
  readonly #now: () => number;
  #lost = 0;

  constructor(journal: Journal, now: () => number) {
    this.#journal = journal;
    this.#now = now;
  }

  /** False when it could not be recorded: then don't start. */
  tryRecord(event: JournalEvent): boolean {
    try {
      this.#journal.record({ at: this.#now(), ...event });
      return true;
    } catch {
      this.#lost += 1;
      return false;
    }
  }

  /** For ending and refusing, which never wait for the journal. A loss is counted for the operator. */
  note(event: JournalEvent): void {
    this.tryRecord(event);
  }

  get lost(): number {
    return this.#lost;
  }
}
