/** Stand-ins for the service's ports. Time moves only when the test says so; setting `time` is somebody changing the clock. */
import { setImmediate } from 'node:timers/promises';

import type { Adapter } from '../../../src/broker/adapter.ts';
import { createBroker } from '../../../src/broker/broker.ts';
import { diskUsage } from '../../../src/core/operations/disk-usage.ts';
import type { ClientSide, JobView } from '../../../src/core/jobs/client-side.ts';
import type { Clock } from '../../../src/core/jobs/waiting.ts';
import type { End } from '../../../src/core/policy/end.ts';
import type { Warrant } from '../../../src/core/policy/warrant.ts';
import type { JournalEntry } from '../../../src/core/journal/events.ts';
import { createService, type Journal, type Limits, type Runtime } from '../../../src/service/index.ts';

export const START = Date.UTC(2026, 11, 28, 9);
export const LIMITS: Limits = { planMs: 600, jobMs: 100, cleanupMs: 20, runningJobs: 2, storedPlans: 3, storedJobs: 3, history: 50 };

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

/** A target that answers when the test tells it to, and ignores being stopped unless told. */
export class ManualTarget implements Adapter {
  readonly operation = diskUsage;
  readonly calls: { readonly target: string; readonly signal: AbortSignal; readonly answer: (value?: unknown) => void; readonly fail: (error: Error) => void }[] = [];

  run({ target }: { readonly target: string }, signal: AbortSignal): Promise<unknown> {
    const { promise, resolve, reject } = Promise.withResolvers<unknown>();
    this.calls.push({ target, signal, answer: (value = GOOD_ANSWER) => resolve(value), fail: reject });
    return promise;
  }

  /** The most recent call. */
  get last() {
    const call = this.calls.at(-1);
    if (call === undefined) throw new Error('the target was never asked');
    return call;
  }
}

export const GOOD_ANSWER = { mount: '/', total_bytes: 10, available_bytes: 5, measured_at: '2026-12-28T09:00:00.000Z' };

export const request = (target = 'web-01', mount = '/') => ({ operation: 'host.disk_usage', target, arguments: { mount } });

export const warrant = (client = 'agent-01', end: End = 'never', id = `for-${client}`): Warrant => ({
  id,
  client,
  environment: 'test',
  end,
  allows: [{ operation: 'host.disk_usage', targets: ['web-01', 'web-02'], arguments: { mount: ['/'] } }],
});

/** A service with an open session for agent-01 and agent-02, both ending never. */
export function setUp({ limits = {}, record }: { readonly limits?: Partial<Limits>; readonly record?: (entry: JournalEntry) => 'kept' | 'full' | void } = {}) {
  const runtime = new FakeRuntime();
  const target = new ManualTarget();
  const entries: JournalEntry[] = [];
  const journal = { record: (entry: JournalEntry) => (record ?? ((kept) => { entries.push(kept); }))(entry) || 'kept' } satisfies Journal;
  const service = createService({
    environment: 'test',
    operations: [diskUsage],
    broker: createBroker([target], () => runtime.now()),
    journal,
    runtime,
    limits: { ...LIMITS, ...limits },
  });
  const { operator } = service;
  operator.open('never', [warrant('agent-01'), warrant('agent-02')], 'code');
  return { runtime, target, entries, service, operator, client: service.forClient('agent-01'), other: service.forClient('agent-02') };
}

export function planned(client: ClientSide, target = 'web-01'): { readonly plan_id: string } {
  const answer = client.plan(request(target));
  if (answer.status !== 'planned') throw new Error(`not planned: ${answer.status}`);
  return { plan_id: answer.plan_id };
}

export function started(client: ClientSide, plan = planned(client)): { readonly job_id: string } {
  const answer = client.run(plan);
  if (!('job_id' in answer)) throw new Error(`not started: ${answer.status}`);
  return { job_id: (answer satisfies JobView).job_id };
}
