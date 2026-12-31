import type { ArgumentValues } from '../core/scripts/arguments.ts';
import type { ScriptRun } from '../core/scripts/ended.ts';
import type { TrustedScript } from '../core/scripts/trusted.ts';

/**
 * Port: runs one version of a script for one target. It does what it is told and decides nothing; the
 * broker in front of it has done the checks.
 */
export interface Runner {
  /** Must settle soon after `signal` aborts, and a listener on `signal` must not throw: Node would end the process. */
  run(call: RunnerCall, signal: AbortSignal): Promise<ScriptRun>;
}

export interface RunnerCall {
  readonly script: TrustedScript;
  readonly target: string;
  readonly args: ArgumentValues;
}
