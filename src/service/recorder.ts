import type { JournalEntry, JournalEvent } from '../core/journal/events.ts';
import type { Journal } from './ports.ts';

/** A journal in memory that forgets the oldest entries. Lost when the process ends. */
export class MemoryJournal implements Journal {
  readonly #max: number;
  #entries: JournalEntry[] = [];

  constructor(max: number) {
    this.#max = max;
  }

  record(entry: JournalEntry): 'kept' {
    this.#entries.push(entry);
    if (this.#entries.length > this.#max) this.#entries.shift();
    return 'kept';
  }

  entries(): readonly JournalEntry[] {
    return [...this.#entries];
  }
}

/** The two ways to record: what may not start unrecorded, and what must go on regardless. */
export class Recorder {
  readonly #journal: Journal;
  readonly #now: () => number;
  /** Ends of jobs that could not be written yet. Few: while nothing can be written, no job starts. */
  #owed: JournalEntry[] = [];
  readonly #full = new Set<string>();
  #lost = 0;
  #lostSinceGap = 0;

  constructor(journal: Journal, now: () => number) {
    this.#journal = journal;
    this.#now = now;
  }

  /** Unless it is `kept`, don't start. `full`: the journal works, but this client has used up its share. */
  tryRecord(event: JournalEvent): 'kept' | 'full' | 'lost' {
    const entry = { at: this.#now(), ...event };
    const done = this.#write(entry);
    if (done === 'lost') {
      if (event.type === 'job-ended' || event.type === 'job-returned') this.#owed.push(entry);
      else this.#lose();
      return done;
    }
    if (event.type === 'job-started') this.#full[done === 'full' ? 'add' : 'delete'](event.client);
    this.#catchUp();
    return done;
  }

  /** For ending and refusing, which never wait for the journal. A loss is counted for the operator. */
  note(event: JournalEvent): void {
    this.tryRecord(event);
  }

  /** What the journal doesn't have, also if it may still get it. */
  get lost(): number {
    return this.#lost + this.#owed.length;
  }

  /** How many clients can't start a job because their share is used up. */
  get full(): number {
    return this.#full.size;
  }

  #write(entry: JournalEntry): 'kept' | 'full' | 'lost' {
    try {
      return this.#journal.record(entry);
    } catch {
      return 'lost';
    }
  }

  #lose(): void {
    this.#lost += 1;
    this.#lostSinceGap += 1;
  }

  /** The journal works again: writes what is owed, and how much is missing. */
  #catchUp(): void {
    this.#owed = this.#owed.filter((entry) => this.#write(entry) === 'lost');
    if (this.#lostSinceGap > 0 && this.#write({ at: this.#now(), type: 'entries-lost', count: this.#lostSinceGap }) !== 'lost') this.#lostSinceGap = 0;
  }
}
