/** One script on several servers. Each of them is a job of its own, which begins when it is its turn. */
import type { GroupResult, GroupView, JobView, NotBegun, SkipReason } from '../core/jobs/client-side.ts';
import { onOf, together } from '../core/jobs/together.ts';
import type { ArgumentValues } from '../core/scripts/arguments.ts';
import { type TrustedScript, versionOf } from '../core/scripts/trusted.ts';
import type { Job } from './job.ts';

/** In characters, as much as for one job. An answer has to fit into one message, when each of them takes six bytes. */
const OUTPUT = 24 * 1024;
const ERRORS = 8 * 1024;

export interface GroupAsked {
  readonly script: string;
  readonly targets: readonly string[];
  readonly arguments: ArgumentValues;
}

export class Group {
  /** That of its plan, so that whoever lost the answer can still ask for it. */
  readonly id: string;
  readonly asked: GroupAsked;
  readonly #version: string;
  readonly #begin: (target: string) => Job | SkipReason;
  /** In the order in which they were named. */
  readonly #servers: Map<string, Job | SkipReason | 'waiting'>;
  #isCancelled = false;
  /** Kept, because it takes a moment to put together and somebody may ask for it again and again. */
  #end: GroupView | null = null;

  constructor(id: string, asked: GroupAsked, script: TrustedScript, begin: (target: string) => Job | SkipReason) {
    this.id = id;
    this.asked = asked;
    this.#version = versionOf(script);
    this.#begin = begin;
    this.#servers = new Map(asked.targets.map((target) => [target, 'waiting']));
  }

  get jobs(): readonly Job[] {
    return [...this.#servers.values()].filter((one) => typeof one !== 'string');
  }

  get waiting(): readonly string[] {
    return [...this.#servers].filter(([, one]) => one === 'waiting').map(([target]) => target);
  }

  /** Their places are still taken, also when nobody waits for them any more. */
  get unreturned(): number {
    return this.jobs.filter(({ returned }) => !returned).length;
  }

  get hasEnded(): boolean {
    return this.waiting.length === 0 && this.jobs.every(({ end }) => end !== null);
  }

  /** The next one begins, or is skipped. */
  next(): void {
    const [target] = this.waiting;
    if (target === undefined) return;
    const begun = this.#begin(target);
    // To begin means to write it down, and that can take everything back.
    if (this.#servers.get(target) === 'waiting') this.#servers.set(target, begun);
    // That holds for the others as well.
    if (begun === 'outdated' || begun === 'not_recorded') this.skip(begun);
  }

  /** Nothing more begins. What runs goes on. */
  skip(reason: SkipReason, which = (_target: string): boolean => true): void {
    for (const target of this.waiting) if (which(target)) this.#servers.set(target, reason);
  }

  stop(): void {
    if (this.hasEnded) return;
    this.#isCancelled = true;
    this.skip('cancelled');
    for (const job of this.jobs) job.stop();
  }

  view(): GroupView {
    if (this.#end !== null) return this.#end;
    const about = { group_id: this.id, script: this.asked.script, version: this.#version, servers: this.#servers.size };
    if (this.hasEnded) return (this.#end = { status: 'ended', ...about, ...this.#results() });
    const [waiting, ended] = [this.waiting.length, [...this.#servers.values()].filter((one) => typeof one === 'string' ? one !== 'waiting' : one.end !== null).length];
    return { status: this.#isCancelled ? 'cancelling' : 'running', ...about, ended, running: this.#servers.size - ended - waiting, waiting };
  }

  /** All about one of them, or undefined when it isn't among them. */
  viewOf(target: string): JobView | NotBegun | undefined {
    const one = this.#servers.get(target);
    if (one === undefined) return undefined;
    if (typeof one !== 'string') return one.view();
    return { ...(one === 'waiting' ? { status: one } : { status: 'skipped', reason: one }), script: this.asked.script, version: this.#version, target };
  }

  #results() {
    const all = this.asked.targets;
    const same = new Map<string, { readonly result: Omitted; readonly targets: string[] }>();
    for (const [target, one] of this.#servers) {
      const result = resultOf(one);
      const key = JSON.stringify(result);
      const others = same.get(key);
      if (others === undefined) same.set(key, { result, targets: [target] });
      else others.targets.push(target);
    }
    const printed = (what: 'output' | 'errors') => new Map([...this.#servers].map(([target, one]) => [target, (typeof one === 'string' ? null : one.end)?.[what] ?? '']));
    const [output, errors] = [together(printed('output'), OUTPUT), together(printed('errors'), ERRORS)];
    return {
      results: [...same.values()].map(({ result, targets }): GroupResult => ({ on: onOf(targets, all), ...result })),
      output: output.said,
      errors: errors.said,
      shortened: output.shortened || errors.shortened,
    };
  }
}

type Omitted = GroupResult extends infer R ? (R extends unknown ? Omit<R, 'on'> : never) : never;

function resultOf(one: Job | SkipReason | 'waiting'): Omitted {
  if (one === 'waiting') return { status: 'skipped', reason: 'cancelled' };
  if (typeof one === 'string') return { status: 'skipped', reason: one };
  const { end } = one;
  if (end === null) throw new Error('only for a group that has ended');
  const { output: _output, errors: _errors, ...rest } = end;
  return rest;
}
