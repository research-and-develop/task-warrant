/** Says when the end of a secret comes near, in a session that stays open for so long that nobody unlocks. */
import type { JournalEvent } from '../core/journal/events.ts';
import { daysLeft, endingIn, SOON } from '../core/servers/ends.ts';
import { daysBetween } from '../kit/time/index.ts';
import type { Vault } from '../vault/index.ts';

export interface EndWatchParts {
  readonly vault: Pick<Vault, 'isOpen' | 'servers'>;
  /** The day of the operator, such as `2027-06-30`. */
  today(): string;
  record(event: JournalEvent): boolean;
  after(ms: number, run: () => void): () => void;
}

const MINUTE = 60_000;
/** So many days before. The unlock itself shows what is near already, so only what comes nearer since then is told. */
const MARKS = [SOON, 3, 0] as const;

export class EndWatch {
  readonly #parts: EndWatchParts;
  /** The last day that was looked at. Null: nothing is open. */
  #last: string | null = null;
  #cancel: () => void = () => {};

  constructor(parts: EndWatchParts) {
    this.#parts = parts;
  }

  start(): void {
    this.#look();
    this.#cancel = this.#parts.after(MINUTE, () => {
      this.start();
    });
  }

  stop(): void {
    this.#cancel();
  }

  /** A computer that slept over a mark is told late. A journey to the west tells nothing twice, but after a clock that was wrong by more the same is told again: it was not true before. */
  #look(): void {
    const { vault, today, record } = this.#parts;
    const [last, now] = [this.#last, today()];
    if (!vault.isOpen || last === null) {
      this.#last = vault.isOpen ? now : null;
      return;
    }
    if (daysBetween(last, now) < -1) this.#last = now;
    if (daysBetween(last, now) <= 0) return;
    this.#last = now;
    const passed = (ends: string) => MARKS.some((mark) => daysBetween(last, ends) > mark && daysBetween(now, ends) <= mark);
    for (const ending of endingIn(vault.servers, passed)) record({ type: 'secret-ending', ...ending, days: daysLeft(ending.ends, now) ?? 0 });
  }
}
