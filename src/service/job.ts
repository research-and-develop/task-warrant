/** One call of the broker, from its start until nothing of it runs any more. */
import type { JobView } from '../core/jobs/client-side.ts';
import { isFinal, type JobEvent, type JobState, nextState } from '../core/jobs/state.ts';
import type { JobFacts } from '../core/journal/events.ts';
import type { Permit } from '../core/policy/decide.ts';
import type { Limits } from './limits.ts';
import type { BrokerPort, Runtime } from './ports.ts';
import type { Recorder } from './recorder.ts';

export interface JobTools {
  readonly broker: BrokerPort;
  readonly runtime: Runtime;
  readonly recorder: Recorder;
  readonly limits: Limits;
}

/** `pending` and `unconfirmed`: the adapter has not returned; for `unconfirmed` nobody waits for it now. */
export type Cleanup = 'none-needed' | 'pending' | 'unconfirmed' | 'confirmed';

/** What the operator sees. No arguments and no result. */
export interface OperatorJobView extends JobFacts {
  readonly warrantId: string;
  readonly startedAt: number;
  readonly status: JobState['status'];
  readonly problem: string | null;
  readonly cleanup: Cleanup;
}

export class Job {
  readonly id: string;
  /** Settles when the adapter has returned or the time for that is over. */
  readonly quiet: Promise<void>;
  readonly #permit: Permit;
  readonly #tools: JobTools;
  readonly #abort = new AbortController();
  readonly #startedAt: number;
  readonly #deadline: number;
  readonly #becomeQuiet: () => void;
  #state: JobState = { status: 'running' };
  #problem: string | null = null;
  #cleanup: Cleanup = 'none-needed';
  #returned = false;
  #cancelTimer: () => void = () => {};

  constructor(id: string, permit: Permit, startedAt: number, tools: JobTools) {
    const { promise, resolve } = Promise.withResolvers<void>();
    this.id = id;
    this.quiet = promise;
    this.#becomeQuiet = resolve;
    this.#permit = permit;
    this.#tools = tools;
    this.#startedAt = startedAt;
    const limit = startedAt + tools.limits.jobMs;
    this.#deadline = permit.end === 'never' ? limit : Math.min(limit, permit.end);
  }

  get returned(): boolean {
    return this.#returned;
  }

  get facts(): JobFacts {
    return { job: this.id, client: this.#permit.client, operation: this.#permit.operation, target: this.#permit.target };
  }

  view(): JobView {
    return { ...this.#state, job_id: this.id, operation: this.#permit.operation, target: this.#permit.target };
  }

  operatorView(): OperatorJobView {
    return {
      ...this.facts,
      warrantId: this.#permit.warrantId,
      startedAt: this.#startedAt,
      status: this.#state.status,
      problem: this.#problem,
      cleanup: this.#cleanup,
    };
  }

  start(): void {
    this.#cancelTimer = this.#tools.runtime.after(Math.max(0, this.#deadline - this.#startedAt), () => {
      this.#reachDeadline();
    });
    void this.#execute();
  }

  /** Takes effect at once; `quiet` tells when nothing runs any more. */
  stop(): void {
    if (this.#state.status !== 'running') return;
    this.#apply({ type: 'stop' });
    this.#stopAdapter();
  }

  async #execute(): Promise<void> {
    let outcome: Awaited<ReturnType<BrokerPort['execute']>>;
    try {
      outcome = await this.#tools.broker.execute(this.#permit, this.#abort.signal);
    } catch {
      outcome = { ok: false, problem: 'broker-failed' };
    }
    this.#returned = true;
    const wasFinal = isFinal(this.#state);
    this.#cancelTimer();
    if (this.#cleanup !== 'none-needed') this.#cleanup = 'confirmed';
    // A timer can be late, for example after the computer slept.
    if (!(this.#tools.runtime.now() < this.#deadline)) this.#reachDeadline();
    if (outcome.ok) this.#apply({ type: 'finished', result: outcome.result });
    else this.#fail(outcome.problem);
    if (wasFinal) this.#tools.recorder.note({ type: 'job-returned', ...this.facts });
    this.#becomeQuiet();
  }

  #fail(problem: string): void {
    if (this.#state.status === 'running') this.#problem = problem;
    this.#apply({ type: 'failed', code: 'target_failed' });
  }

  #reachDeadline(): void {
    const byPermission = this.#permit.end !== 'never' && this.#permit.end <= this.#deadline;
    this.#apply(byPermission ? { type: 'stop' } : { type: 'failed', code: 'timed_out' });
    if (!this.#returned) this.#stopAdapter();
  }

  #stopAdapter(): void {
    this.#cancelTimer();
    this.#cleanup = 'pending';
    this.#cancelTimer = this.#tools.runtime.after(this.#tools.limits.cleanupMs, () => {
      this.#cleanup = 'unconfirmed';
      this.#apply({ type: 'stopped' });
      this.#becomeQuiet();
    });
    this.#abort.abort();
  }

  #apply(event: JobEvent): void {
    const before = this.#state;
    this.#state = nextState(before, event);
    if (isFinal(before) || !isFinal(this.#state)) return;
    // For a time limit there is no word from the target, so the public code says it.
    const problem = this.#state.status === 'failed' ? (this.#problem ?? this.#state.code) : null;
    this.#tools.recorder.note({ type: 'job-ended', status: this.#state.status, problem, returned: this.#returned, ...this.facts });
  }
}
