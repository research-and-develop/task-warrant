/**
 * The gate in front of the scripts. It trusts nobody's word that a call is
 * allowed: it takes a permit, once, before its end.
 */
import { isPermit, type Permit } from '../core/policy/decide.ts';
import { isRunning } from '../core/policy/end.ts';
import type { ScriptRun } from '../core/scripts/ended.ts';
import type { Runner } from './runner.ts';

/** `not-permitted`: nothing ran. `runner-failed`: nobody knows. The runner's own error text goes nowhere: it may quote a secret. */
export type Outcome = { readonly ok: true; readonly run: ScriptRun } | { readonly ok: false; readonly problem: 'not-permitted' | 'runner-failed' };

export interface Broker {
  /** Never rejects. The runner is called before the first `await`, or not at all. */
  execute(permit: unknown, signal: AbortSignal): Promise<Outcome>;
}

export function createBroker(runner: Runner, now: () => number): Broker {
  const used = new WeakSet<Permit>();
  return {
    async execute(permit, signal) {
      if (!isPermit(permit) || used.has(permit) || !isRunning(permit.end, now()) || signal.aborted) return { ok: false, problem: 'not-permitted' };
      used.add(permit);
      try {
        return { ok: true, run: await runner.run({ script: permit.script, target: permit.target, args: permit.arguments }, signal) };
      } catch {
        return { ok: false, problem: 'runner-failed' };
      }
    },
  };
}
