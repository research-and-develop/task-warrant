import type { JournalEvent } from '../core/journal/events.ts';
import type { Factor } from '../core/operator/desk.ts';
import { type End, isRunning } from '../core/policy/end.ts';
import { isOpen, type Session } from '../core/policy/session.ts';
import type { Warrant } from '../core/policy/warrant.ts';
import type { OperatorJobView } from './job.ts';
import { JobHistory } from './job-history.ts';
import type { Limits } from './limits.ts';
import type { Runtime } from './ports.ts';
import type { Recorder } from './recorder.ts';
import { WorkSession } from './work-session.ts';

export interface LockReport {
  /** Jobs of which something may still run, those of earlier sessions included. */
  readonly unconfirmed: number;
}

export interface OperatorView {
  readonly session: Session;
  readonly jobs: readonly OperatorJobView[];
  /** Servers of groups where nothing has begun yet. */
  readonly waiting: number;
  /** Entries the journal could not keep. */
  readonly unrecorded: number;
  /** Clients whose jobs don't start, because their share of the journal is used up. */
  readonly logFull: number;
}

/** The end is looked at so often at least, because a clock can be set, and a timer may stand still while a laptop sleeps. */
const LOOK_MS = 60_000;

/** The operator's side: at most one session is open, and closing it takes everything back. */
export class Sessions {
  readonly #limits: Limits;
  readonly #recorder: Recorder;
  readonly #now: () => number;
  readonly #after: Runtime['after'];
  readonly #onClosed: () => void;
  #stopTimer = (): void => {};
  readonly jobs: JobHistory;
  #open: WorkSession | null = null;

  constructor(limits: Limits, recorder: Recorder, now: () => number, after: Runtime['after'], onClosed = (): void => {}) {
    this.#limits = limits;
    this.#recorder = recorder;
    this.#now = now;
    this.#after = after;
    this.#onClosed = onClosed;
    this.jobs = new JobHistory(limits.history);
  }

  /** Closes the session before it, if there is one. False: this one could not be recorded, so everything stays locked. */
  open(end: End, warrants: readonly Warrant[], factor: Factor): boolean {
    if (!isRunning(end, this.#now())) throw new RangeError("a session needs an end in the future, or 'never'");
    this.current();
    this.#close('locked');
    const next = new WorkSession({ state: 'open', end }, warrants, this.#limits, this.jobs);
    const agents = [...new Set(warrants.map(({ client }) => client))];
    if (!this.record({ type: 'session-opened', end, warrants: warrants.map(({ id }) => id), agents, factor })) return false;
    this.#open = next;
    this.#watchEnd(end);
    return true;
  }

  /** The session is locked when this returns. The promise only reports how the jobs ended that still ran. */
  async lock(): Promise<LockReport> {
    // It may have ended by itself, and nobody noticed yet.
    this.current();
    this.#close('locked');
    const active = this.jobs.unreturned;
    await Promise.all(active.map(({ quiet }) => quiet));
    return { unconfirmed: active.filter(({ isGone }) => !isGone).length };
  }

  /** The open session, or null. Closes one whose end has passed. */
  current(): WorkSession | null {
    if (this.#open !== null && !isOpen(this.#open.session, this.#now())) this.#close('ended');
    return this.#open;
  }

  /** False: it was not kept, so what it says must not happen. */
  record(event: JournalEvent): boolean {
    return this.#recorder.tryRecord(event) === 'kept';
  }

  now(): number {
    return this.#now();
  }

  warrants(): readonly Warrant[] {
    return this.current()?.warrants ?? [];
  }

  /** A place is free. */
  goOn(): void {
    this.current()?.turns.go();
  }

  stopScripts(names: readonly string[]): void {
    this.#open?.turns.skip((script) => names.includes(script));
    for (const job of this.jobs.unreturned) if (names.includes(job.facts.script)) job.stop();
  }

  stopOn(target: string): void {
    this.#open?.turns.skip((_script, on) => on === target);
    this.#open?.close(target);
    for (const job of this.jobs.unreturned) if (job.facts.target === target) job.stop();
  }

  noteStop(): void {
    this.#recorder.note({ type: 'service-stopped' });
  }

  view(): OperatorView {
    return {
      session: this.current()?.session ?? { state: 'locked' },
      jobs: this.jobs.views(),
      waiting: this.#open?.turns.waiting ?? 0,
      unrecorded: this.#recorder.lost,
      logFull: this.#recorder.full,
    };
  }

  /** So that jobs stop and the log says so when the session ends, and not when somebody asks next. */
  #watchEnd(end: End): void {
    if (end === 'never') return;
    const look = () => {
      if (this.current() !== null) this.#watchEnd(end);
    };
    this.#stopTimer = this.#after(Math.min(end - this.#now(), LOOK_MS), look, true);
  }

  #close(why: 'locked' | 'ended'): void {
    const closing = this.#open;
    if (closing === null) return;
    this.#open = null;
    this.#stopTimer();
    this.#onClosed();
    closing.stopAll();
    this.#recorder.note({ type: 'session-closed', why });
  }
}
