import path from 'node:path';

import type { CliProcess } from './command.ts';
import { COMMANDS } from './commands/index.ts';
import { EXIT, type ExitCode } from './exit-code.ts';
import { guide } from './guide.ts';
import { guideToServers } from './guide-servers.ts';
import { ownCommand, quoted } from './own-command.ts';
import { runCommand } from './run-command.ts';
import { printUsage } from './usage.ts';

const HELP: ReadonlySet<string> = new Set(['--help', '-h', 'help']);

/** Beside the compiled program, in the repository and in the package. */
const LIBRARY = path.join(import.meta.dirname, '..', '..', 'library');

function pageAbout(topic: string | undefined, command: (args: string) => string): readonly string[] | null {
  if (topic === 'scripts') return guide(command);
  return topic === 'servers' ? guideToServers(command, quoted(LIBRARY)) : null;
}

/** The `twarrant` command line: arguments in, exit code out. Tested without a process; index.ts is the entry. */
export async function main(argv: readonly string[], host: CliProcess, commands = COMMANDS): Promise<ExitCode> {
  const { io } = host;
  const [name, ...rest] = argv;
  if (name === undefined) {
    io.err('twarrant: no command given. Run "twarrant --help".');
    return EXIT.usage;
  }
  const page = name === 'help' && rest.length === 1 ? pageAbout(rest[0], (args) => ownCommand({ script: host.script, options: {} }, args)) : null;
  if (page !== null) {
    for (const line of page) io.out(line);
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
