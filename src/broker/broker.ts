/**
 * The gate in front of the targets. It trusts nobody's word that a call is
 * allowed: it takes a permit, once, before its end.
 */
import { isPermit, type Permit } from '../core/policy/decide.ts';
import { isRunning } from '../core/policy/end.ts';
import type { UnknownRecord } from '../kit/schema/index.ts';
import type { Adapter } from './adapter.ts';

/** `problem` is for the operator. An adapter's own error text goes nowhere: it may quote a secret. */
export type Outcome = { readonly ok: true; readonly result: UnknownRecord } | { readonly ok: false; readonly problem: BrokerProblem };

export type BrokerProblem = 'not-permitted' | 'no-adapter' | 'adapter-failed' | 'answer-refused';

export interface Broker {
  /** Never rejects. An adapter is called before the first `await`, or not at all. */
  execute(permit: unknown, signal: AbortSignal): Promise<Outcome>;
}

export function createBroker(adapters: readonly Adapter[], now: () => number): Broker {
  const byName = new Map(adapters.map((adapter) => [adapter.operation.name, adapter]));
  if (byName.size !== adapters.length) throw new Error('two adapters carry out the same operation; remove one');
  const used = new WeakSet<Permit>();

  return {
    async execute(permit, signal) {
      if (!isPermit(permit) || used.has(permit) || !isRunning(permit.end, now()) || signal.aborted) return failure('not-permitted');
      used.add(permit);
      const adapter = byName.get(permit.operation);
      return adapter === undefined ? failure('no-adapter') : await call(adapter, permit, signal);
    },
  };
}

async function call(adapter: Adapter, permit: Permit, signal: AbortSignal): Promise<Outcome> {
  try {
    const answer = await adapter.run({ target: permit.target, arguments: permit.arguments }, signal);
    const result = adapter.operation.checkResult(permit.arguments, answer);
    return result === null ? failure('answer-refused') : { ok: true, result };
  } catch {
    return failure('adapter-failed');
  }
}

const failure = (problem: BrokerProblem): Outcome => ({ ok: false, problem });
