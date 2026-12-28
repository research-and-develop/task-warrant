import { parseArgs } from 'node:util';

import type { CliCommand, CliProcess } from './command.ts';
import { COMMANDS } from './commands/index.ts';
import { EXIT, type ExitCode } from './exit-code.ts';
import { printCommandUsage, printUsage } from './usage.ts';

const HELP: ReadonlySet<string> = new Set(['--help', '-h', 'help']);

/** The `twarrant` command line: arguments in, exit code out. Tested without a process; index.ts is the entry. */
export async function main(argv: readonly string[], host: CliProcess, commands = COMMANDS): Promise<ExitCode> {
  const { io } = host;
  const [name, ...rest] = argv;
  if (name === undefined) {
    io.err('twarrant: no command given. Run "twarrant --help".');
    return EXIT.usage;
  }
  if (HELP.has(name)) {
    if (rest.length > 0) {
      io.err(`twarrant: unexpected argument "${rest[0] ?? ''}" after "${name}". For a command, run "twarrant <command> --help".`);
      return EXIT.usage;
    }
    printUsage(io, commands);
    return EXIT.ok;
  }
  const command = commands.find((candidate) => candidate.name === name);
  if (command === undefined) {
    io.err(`twarrant: unknown command "${name}". Run "twarrant --help".`);
    return EXIT.usage;
  }
  return runCommand(command, rest, host);
}

async function runCommand(command: CliCommand, args: string[], { io, stdio }: CliProcess): Promise<ExitCode> {
  try {
    const options = { ...command.options, help: { type: 'boolean', short: 'h' } } as const;
    const { values, tokens } = parseArgs({ args, options, strict: true, allowPositionals: false, tokens: true });
    const given = tokens.flatMap((token) => (token.kind === 'option' ? [token.name] : []));
    const twice = given.find((option, index) => given.indexOf(option) !== index);
    if (twice !== undefined) {
      // Node would let the last one win, without a word.
      io.err(`twarrant ${command.name}: --${twice} is given twice`);
      return EXIT.usage;
    }
    if (values.help === true) {
      printCommandUsage(io, command);
      return EXIT.ok;
    }
    return await command.run({ io, stdio, options: values });
  } catch (error) {
    if (isArgumentError(error)) {
      io.err(`twarrant ${command.name}: ${error.message}`);
      return EXIT.usage;
    }
    // The raw error may quote untrusted or sensitive data, so it is never printed.
    io.err(`twarrant ${command.name}: INTERNAL: unexpected error`);
    return EXIT.failed;
  }
}

function isArgumentError(error: unknown): error is TypeError {
  return error instanceof TypeError && 'code' in error && String(error.code).startsWith('ERR_PARSE_ARGS');
}
