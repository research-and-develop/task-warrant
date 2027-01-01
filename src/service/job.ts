/** One script on one target, from its start until nothing of it runs any more. */
import type { JobView } from '../core/jobs/client-side.ts';
import { endOf, type EndedJob, isFinal, type JobState, lostEnd, type StopReason } from '../core/jobs/state.ts';
import type { JobFacts } from '../core/journal/events.ts';
import type { Permit } from '../core/policy/decide.ts';
import { versionOf } from '../core/scripts/trusted.ts';
import type { Limits } from './limits.ts';
import type { BrokerPort, Runtime } from './ports.ts';
import type { Recorder } from './recorder.ts';

export interface JobTools {
  readonly broker: BrokerPort;
  readonly runtime: Runtime;
  readonly recorder: Recorder;
  readonly limits: Limits;
  /** Its place is free again. Must not throw. */
  readonly onReturned: () => void;
}

/** `pending`: it was told to stop, and somebody waits for that. `unconfirmed`: something of it may still run. */
export type Cleanup = 'none-needed' | 'pending' | 'unconfirmed' | 'confirmed';

/** What the operator sees. No arguments and no output. */
export interface OperatorJobView extends JobFacts {
  readonly warrantId: string;
  readonly startedAt: number;
  readonly status: JobState['status'];
  readonly problem: string | null;
  readonly cleanup: Cleanup;
}

export class Job {
  readonly id: string;
  /** Settles when the script has come back or the time for that is over. */
  readonly quiet: Promise<void>;
  /** It keeps its place as one of a group until it is back, also when the group has ended. */
  readonly isInGroup: boolean;
  readonly #permit: Permit;
  readonly #tools: JobTools;
  readonly #abort = new AbortController();
  readonly #startedAt: number;
  readonly #deadline: number;
  readonly #becomeQuiet: () => void;
  #state: JobState = { status: 'running' };
  #problem: string | null = null;
  #stop: StopReason | null = null;
  #cleanup: Cleanup = 'none-needed';
  #returned = false;
  #cancelTimer: () => void = () => {};

  constructor(id: string, permit: Permit, startedAt: number, tools: JobTools, isInGroup: boolean) {
    const { promise, resolve } = Promise.withResolvers<void>();
    this.id = id;
    this.isInGroup = isInGroup;
    this.quiet = promise;
    this.#becomeQuiet = resolve;
    this.#permit = permit;
    this.#tools = tools;
    this.#startedAt = startedAt;
    const limit = startedAt + permit.script.header.minutes * tools.limits.minuteMs;
    this.#deadline = permit.end === 'never' ? limit : Math.min(limit, permit.end);
  }

  /** Nobody waits for it any more, and its place is free. */
  get returned(): boolean {
    return this.#returned;
  }

  /** Nothing of it runs any more, as far as anybody can know. */
  get isGone(): boolean {
    return this.#returned && this.#cleanup !== 'unconfirmed';
  }

  get facts(): JobFacts {
    const { client, script, target } = this.#permit;
    return { job: this.id, client, script: script.header.name, checksum: script.checksum, target };
  }

  /** It says that it changes something. */
  get mayChange(): boolean {
    return this.#permit.script.header.changes !== null;
  }

  /** Null: not yet. */
  get end(): EndedJob | null {
    return isFinal(this.#state) ? this.#state : null;
  }

  view(): JobView {
    const { script, target } = this.#permit;
    return { ...this.#state, job_id: this.id, script: script.header.name, version: versionOf(script), target };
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
      const byPermission = this.#permit.end !== 'never' && this.#permit.end <= this.#deadline;
      this.#tellToStop(byPermission ? 'asked' : 'late');
    });
    void this.#execute();
  }

  /** Takes effect at once; `quiet` tells when nothing runs any more. */
  stop(): void {
    this.#tellToStop('asked');
  }

  async #execute(): Promise<void> {
    let outcome: Awaited<ReturnType<BrokerPort['execute']>>;
    try {
      outcome = await this.#tools.broker.execute(this.#permit, this.#abort.signal);
    } catch {
      outcome = { ok: false, problem: 'runner-failed' };
    }
    this.#returned = true;
    this.#cancelTimer();
    const wasFinal = isFinal(this.#state);
    const isGone = outcome.ok ? outcome.run.ended === 'not_started' || outcome.run.isAllGone : outcome.problem === 'not-permitted';
    if (!isGone) this.#cleanup = 'unconfirmed';
    else if (this.#cleanup !== 'none-needed') this.#cleanup = 'confirmed';
    if (wasFinal) {
      if (isGone) this.#tools.recorder.note({ type: 'job-returned', ...this.facts });
    } else {
      this.#end(outcome.ok ? endOf(outcome.run, this.#stop, this.#permit.script.header.login !== null) : { ...lostEnd(this.#stop), may_still_run: !isGone }, outcome.ok ? null : outcome.problem);
    }
    this.#becomeQuiet();
    this.#tools.onReturned();
  }

  /** The first reason counts. The state is final only once the script is back, or nobody waits for that any more. */
  #tellToStop(why: StopReason): void {
    if (this.#state.status !== 'running') return;
    this.#state = { status: 'cancelling' };
    this.#stop = why;
    this.#cancelTimer();
    this.#cleanup = 'pending';
    this.#cancelTimer = this.#tools.runtime.after(this.#tools.limits.cleanupMs, () => {
      this.#cleanup = 'unconfirmed';
      this.#end(lostEnd(why), null);
      this.#becomeQuiet();
    });
    this.#abort.abort();
  }

  #end(state: JobState & { readonly exit_code: number | null }, problem: string | null): void {
    this.#state = state;
    this.#problem = problem ?? (state.status === 'failed' ? state.code : null);
    this.#tools.recorder.note({ type: 'job-ended', status: state.status, problem: this.#problem, exitCode: state.exit_code, returned: this.isGone, ...this.facts });
  }
}
