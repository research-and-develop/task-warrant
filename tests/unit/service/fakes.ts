/** Stand-ins for the service's ports. Time moves only when the test says so; setting `time` is somebody changing the clock. */
import { setImmediate } from 'node:timers/promises';

import { createBroker } from '../../../src/broker/broker.ts';
import type { Runner, RunnerCall } from '../../../src/broker/runner.ts';
import type { ClientSide, JobView } from '../../../src/core/jobs/client-side.ts';
import type { Clock } from '../../../src/core/jobs/waiting.ts';
import type { End } from '../../../src/core/policy/end.ts';
import type { Warrant } from '../../../src/core/policy/warrant.ts';
import type { ScriptRun } from '../../../src/core/scripts/ended.ts';
import type { TrustedScript } from '../../../src/core/scripts/trusted.ts';
import type { Place } from '../../../src/core/servers/server.ts';
import type { JournalEntry } from '../../../src/core/journal/events.ts';
import { createService, type Journal, type Limits, type Runtime } from '../../../src/service/index.ts';
import { trusted } from '../core/scripts/trusted.ts';

export const START = Date.UTC(2026, 11, 28, 9);
export const LIMITS: Limits = { planMs: 600, minuteMs: 100, cleanupMs: 20, runningJobs: 2, runningInAll: 5, runningInGroups: 1, storedPlans: 3, storedJobs: 3, storedGroups: 2, history: 50 };

/** Everything that is ready to run has run: promises, not time. */
export const settle = (): Promise<void> => setImmediate();

export class FakeRuntime implements Runtime {
  time = START;
  #elapsed = 0;
  #ids = 0;
  #timers: { readonly at: number; readonly run: () => void }[] = [];

  now(): number {
    return this.time;
  }

  elapsed(): number {
    return this.#elapsed;
  }

  newId(): string {
    this.#ids += 1;
    return `id-${this.#ids}`;
  }

  after(ms: number, run: () => void): () => void {
    if (!(ms >= 0 && ms < 2 ** 31)) throw new RangeError(`a real timer can't wait ${ms} ms`);
    const timer = { at: this.#elapsed + ms, run };
    this.#timers.push(timer);
    return () => {
      this.#timers = this.#timers.filter((other) => other !== timer);
    };
  }

  get waiting(): number {
    return this.#timers.length;
  }

  /** Whether something is due so soon. */
  isDueWithin(ms: number): boolean {
    return this.#timers.some(({ at }) => at <= this.#elapsed + ms);
  }

  /** Moves the time and runs what is due, in order. */
  async advance(ms: number): Promise<void> {
    const end = this.#elapsed + ms;
    for (let due = this.#next(end); due !== undefined; due = this.#next(end)) {
      this.#timers = this.#timers.filter((other) => other !== due);
      this.#pass(due.at);
      due.run();
      await settle();
    }
    this.#pass(end);
  }

  #pass(until: number): void {
    this.time += until - this.#elapsed;
    this.#elapsed = until;
  }

  #next(end: number) {
    return this.#timers.filter(({ at }) => at <= end).sort((a, b) => a.at - b.at)[0];
  }
}

/** The same time as an agent's side needs it. */
export const clockOf = (runtime: FakeRuntime): Clock => ({ now: () => runtime.elapsed(), after: (ms, run) => runtime.after(ms, run) });

/** Runs nothing: a script ends when the test tells it to, and ignores being stopped unless told. */
export class ManualRunner implements Runner {
  readonly calls: { readonly script: TrustedScript; readonly target: string; readonly args: RunnerCall['args']; readonly signal: AbortSignal; readonly end: (change?: Partial<Ended>) => void; readonly notStarted: () => void; readonly fail: (error: Error) => void }[] = [];

  run({ script, target, args }: RunnerCall, signal: AbortSignal): Promise<ScriptRun> {
    const { promise, resolve, reject } = Promise.withResolvers<ScriptRun>();
    this.calls.push({ script, target, args, signal, end: (change = {}) => resolve({ ...GOOD_RUN, ...change }), notStarted: () => resolve({ ended: 'not_started', why: 'no_program' }), fail: reject });
    return promise;
  }

  /** The most recent call. */
  get last() {
    const call = this.calls.at(-1);
    if (call === undefined) throw new Error('nothing was started');
    return call;
  }
}

export type Ended = Exclude<ScriptRun, { readonly ended: 'not_started' }>;
export const GOOD_RUN: Ended = { ended: 'by_itself', exitCode: 0, output: 'fine\n', errors: '', isAllGone: true, isRemoved: true };
/** What a client sees of it. */
export const GOOD_LEFT = { exit_code: 0, output: 'fine\n', errors: '', may_still_run: false };
export const NOTHING_LEFT = { exit_code: null, output: '', errors: '', may_still_run: false };

/** One reads, one changes something. */
export const SCRIPTS: readonly TrustedScript[] = [trusted('disk-report', { args: [{ name: 'limit', kind: 'number', min: 1, max: 100 }] }), trusted('pack-notes', { changes: 'packs notes' }, 'b')];

export const PLACES: readonly Place[] = ['web-01', 'web-02', 'web-03'].map((name) => ({ name, hasLogin: true, secrets: 'all' }));

export const request = (target = 'web-01', limit = 80) => ({ script: 'disk-report', target, arguments: { limit } });
export const packing = (target = 'web-01') => ({ script: 'pack-notes', target, arguments: {} });

export const warrant = (client = 'agent-01', end: End = 'never', id = `for-${client}`): Warrant => ({
  id,
  client,
  environment: 'test',
  end,
  allows: [{ scripts: 'all', mayChange: true, targets: ['web-01', 'web-02'] }],
});

/** A service with an open session for agent-01 and agent-02, both ending never. */
export function setUp({ limits = {}, record }: { readonly limits?: Partial<Limits>; readonly record?: (entry: JournalEntry) => 'kept' | 'full' | void } = {}) {
  const runtime = new FakeRuntime();
  const target = new ManualRunner();
  /** What is trusted, and where it can run. A test can change it. */
  const shelf = { scripts: SCRIPTS, places: PLACES };
  const entries: JournalEntry[] = [];
  const journal = { record: (entry: JournalEntry) => (record ?? ((kept) => { entries.push(kept); }))(entry) || 'kept' } satisfies Journal;
  const service = createService({
    environment: 'test',
    scripts: () => shelf.scripts,
    places: () => shelf.places,
    broker: createBroker(target, () => runtime.now()),
    journal,
    runtime,
    limits: { ...LIMITS, ...limits },
  });
  const { operator } = service;
  operator.open('never', [warrant('agent-01'), warrant('agent-02')], 'code');
  return { runtime, target, shelf, entries, service, operator, client: service.forClient('agent-01'), other: service.forClient('agent-02') };
}

export function planned(client: ClientSide, target: string | ReturnType<typeof packing | typeof request> = 'web-01'): { readonly plan_id: string } {
  const answer = client.plan(typeof target === 'string' ? request(target) : target);
  if (answer.status !== 'planned') throw new Error(`not planned: ${answer.status}`);
  return { plan_id: answer.plan_id };
}

/** What stands in every answer about a job of `disk-report` on web-01. */
export const about = (job: { readonly job_id: string }) => ({ ...job, script: 'disk-report', version: 'a'.repeat(12), target: 'web-01' });

export function started(client: ClientSide, plan = planned(client)): { readonly job_id: string } {
  const answer = client.run(plan);
  if (!('job_id' in answer)) throw new Error(`not started: ${answer.status}`);
  return { job_id: (answer satisfies JobView).job_id };
}
