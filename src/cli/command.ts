import type { ParseArgsOptionsConfig } from 'node:util';

import type { ExitCode } from './exit-code.ts';
import type { CliIo } from './io.ts';
import type { Stdio } from './stdio.ts';

/** What the process offers a command. */
export interface CliProcess {
  readonly io: CliIo;
  readonly stdio: Stdio;
}

export interface CommandCall extends CliProcess {
  /** The options as given, checked against the command's `options`. */
  readonly options: Readonly<Record<string, unknown>>;
}

/** One `twarrant <name>` command: one file in ./commands, one entry in its index. */
export interface CliCommand {
  readonly name: string;
  readonly summary: string;
  readonly options: ParseArgsOptionsConfig;
  run(call: CommandCall): ExitCode | Promise<ExitCode>;
}
