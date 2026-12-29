import { parseArgs } from 'node:util';

import { LocalProblem } from '../local/index.ts';
import type { CliCommand, CliProcess } from './command.ts';
import { EXIT, type ExitCode } from './exit-code.ts';
import { UsageProblem } from './options.ts';
import { printCommandUsage } from './usage.ts';

/** Reads the arguments of one command and runs it. `title` is how a person calls it, and starts every error. */
export async function runCommand(title: string, command: CliCommand, args: string[], { io, stdio, script, terminal, browser }: CliProcess): Promise<ExitCode> {
  try {
    const options = { ...command.options, help: { type: 'boolean', short: 'h' } } as const;
    const { values, positionals, tokens } = parseArgs({ args, options, strict: true, allowPositionals: command.takes !== undefined, tokens: true });
    const given = tokens.flatMap((token) => (token.kind === 'option' ? [token.name] : []));
    const twice = given.find((option, index) => given.indexOf(option) !== index);
    if (twice !== undefined) {
      // Node would let the last one win, without a word.
      io.err(`${title}: --${twice} is given twice`);
      return EXIT.usage;
    }
    if (values.help === true) {
      printCommandUsage(io, title, command);
      return EXIT.ok;
    }
    return await command.run({ io, stdio, script, terminal, browser, options: values, args: positionals });
  } catch (error) {
    if (isArgumentError(error) || error instanceof UsageProblem) {
      io.err(`${title}: ${error.message}`);
      return EXIT.usage;
    }
    if (error instanceof LocalProblem) {
      io.err(`${title}: ${error.message}`);
      return EXIT.failed;
    }
    // The raw error may quote untrusted or sensitive data, so it is never printed.
    io.err(`${title}: INTERNAL: unexpected error`);
    return EXIT.failed;
  }
}

function isArgumentError(error: unknown): error is TypeError {
  return error instanceof TypeError && 'code' in error && String(error.code).startsWith('ERR_PARSE_ARGS');
}
