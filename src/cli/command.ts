import type { ParseArgsOptionsConfig } from 'node:util';

import type { ScriptRun } from '../core/scripts/ended.ts';
import type { Order } from '../runner/index.ts';
import type { ExitCode } from './exit-code.ts';
import type { CliIo } from './io.ts';
import type { Stdio } from './stdio.ts';
import type { Terminal } from './terminal.ts';

/** What the process offers a command. */
export interface CliProcess {
  readonly io: CliIo;
  readonly stdio: Stdio;
  /** The full path of this program, for commands that a person copies. */
  readonly script: string;
  /** Null when nobody is there to answer. Whoever opens it closes it. */
  terminal(): Terminal | null;
  /** Opens the page of the service in the browser. False: the person has to. */
  browser(address: string): Promise<boolean>;
  /** Runs a trusted script with made-up secrets. `folder` holds one folder for each run. */
  runScript(order: Order, folder: string, signal: AbortSignal): Promise<ScriptRun>;
  /** For a command that asks nothing: from now on somebody who wants out aborts this. */
  interrupted(): AbortSignal;
}

export interface CommandCall extends CliProcess {
  /** The options as given, checked against the command's `options`. */
  readonly options: Readonly<Record<string, unknown>>;
  /** What stands there without a name. Always empty unless the command `takes` something. */
  readonly args: readonly string[];
}

/** One `twarrant <name>` command: one file in ./commands, one entry in its index. */
export interface CliCommand {
  readonly name: string;
  readonly summary: string;
  readonly options: ParseArgsOptionsConfig;
  /** Its arguments without a name, as the usage line shows them. Left out: it takes none. */
  readonly takes?: string;
  run(call: CommandCall): ExitCode | Promise<ExitCode>;
}
