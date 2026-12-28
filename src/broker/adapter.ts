import type { Operation } from '../core/operations/operation.ts';
import type { UnknownRecord } from '../kit/schema/index.ts';

/**
 * Port: carries out one operation on a target. An adapter does what it is told
 * and decides nothing; the broker in front of it has done the checks.
 */
export interface Adapter {
  readonly operation: Operation;
  /**
   * The target's answer, unchecked. Must settle soon after `signal` aborts, and
   * a listener on `signal` must not throw: Node would end the process.
   */
  run(call: AdapterCall, signal: AbortSignal): Promise<unknown>;
}

export interface AdapterCall {
  readonly target: string;
  readonly arguments: UnknownRecord;
}
