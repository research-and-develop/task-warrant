import type { CliProcess } from './command.ts';
import { COMMANDS } from './commands/index.ts';
import { EXIT, type ExitCode } from './exit-code.ts';
import { guide } from './guide.ts';
import { ownCommand } from './own-command.ts';
import { runCommand } from './run-command.ts';
import { printUsage } from './usage.ts';

const HELP: ReadonlySet<string> = new Set(['--help', '-h', 'help']);

/** The `twarrant` command line: arguments in, exit code out. Tested without a process; index.ts is the entry. */
export async function main(argv: readonly string[], host: CliProcess, commands = COMMANDS): Promise<ExitCode> {
  const { io } = host;
  const [name, ...rest] = argv;
  if (name === undefined) {
    io.err('twarrant: no command given. Run "twarrant --help".');
    return EXIT.usage;
  }
  if (name === 'help' && rest.length === 1 && rest[0] === 'scripts') {
    for (const line of guide((args) => ownCommand({ script: host.script, options: {} }, args))) io.out(line);
    return EXIT.ok;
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
  return runCommand(`twarrant ${command.name}`, command, rest, host);
}
