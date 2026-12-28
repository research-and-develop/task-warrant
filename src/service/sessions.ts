import { type End, isRunning } from '../core/policy/end.ts';
import { isOpen, type Session } from '../core/policy/session.ts';
import type { Warrant } from '../core/policy/warrant.ts';
import type { Job, OperatorJobView } from './job.ts';
import type { Limits } from './limits.ts';
import type { Recorder } from './recorder.ts';
import { WorkSession } from './work-session.ts';

export interface LockReport {
  /** Jobs whose adapter didn't confirm that it stopped. */
  readonly unconfirmed: number;
}

export interface OperatorView {
  readonly session: Session;
  readonly jobs: readonly OperatorJobView[];
  /** Entries the journal could not keep. */
  readonly unrecorded: number;
}

/** The operator's side: at most one session is open, and closing it takes everything back. */
export class Sessions {
  readonly #limits: Limits;
  readonly #recorder: Recorder;
  readonly #now: () => number;
  #open: WorkSession | null = null;
  #history: Job[] = [];

  constructor(limits: Limits, recorder: Recorder, now: () => number) {
    this.#limits = limits;
    this.#recorder = recorder;
    this.#now = now;
  }

  /** Closes the session before it, if there is one. */
  open(end: End, warrants: readonly Warrant[]): void {
    if (!isRunning(end, this.#now())) throw new RangeError("a session needs an end in the future, or 'never'");
    this.#close('locked');
    const next = new WorkSession({ state: 'open', end }, warrants, this.#limits);
    if (!this.#recorder.tryRecord({ type: 'session-opened', end, warrants: warrants.map(({ id }) => id) })) {
      throw new Error('the journal could not record the session, so it stays locked');
    }
    this.#open = next;
  }

  /** The session is locked when this returns. The promise only reports how the running jobs ended. */
  lock(): Promise<LockReport> {
    const active = this.#close('locked');
    return Promise.all(active.map(({ quiet }) => quiet)).then(() => ({ unconfirmed: active.filter(({ returned }) => !returned).length }));
  }

  /** The open session, or null. Closes one whose end has passed. */
  current(): WorkSession | null {
    if (this.#open !== null && !isOpen(this.#open.session, this.#now())) this.#close('ended');
    return this.#open;
  }

  remember(job: Job): void {
    this.#history.push(job);
    if (this.#history.length > this.#limits.history) this.#history.shift();
  }

  view(): OperatorView {
    return {
      session: this.current()?.session ?? { state: 'locked' },
      jobs: this.#history.map((job) => job.operatorView()),
      unrecorded: this.#recorder.lost,
    };
  }

  #close(why: 'locked' | 'ended'): ReturnType<WorkSession['stopAll']> {
    const closing = this.#open;
    if (closing === null) return [];
    this.#open = null;
    const active = closing.stopAll();
    this.#recorder.note({ type: 'session-closed', why });
    return active;
  }
}
