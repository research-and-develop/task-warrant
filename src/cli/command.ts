import type { ParseArgsOptionsConfig } from 'node:util';

import type { ExitCode } from './exit-code.ts';
import type { CliIo } from './io.ts';

/** One `twarrant <name>` command: one file in ./commands, one entry in its index. */
export interface CliCommand {
  readonly name: string;
  readonly summary: string;
  readonly options: ParseArgsOptionsConfig;
  run(io: CliIo): ExitCode | Promise<ExitCode>;
}
