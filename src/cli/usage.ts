import type { CliCommand } from './command.ts';
import type { CliIo } from './io.ts';

export function printUsage(io: CliIo, commands: readonly CliCommand[]): void {
  io.out('TaskWarrant: time-limited grants for AI agents that run scripts against infrastructure');
  io.out('');
  io.out('usage: twarrant <command> [options]');
  io.out('');
  for (const command of commands) io.out(`  ${command.name.padEnd(10)} ${command.summary}`);
  io.out('');
  io.out('  --help     show this help, or the help of a command');
}

export function printCommandUsage(io: CliIo, command: CliCommand): void {
  const options = Object.entries(command.options).map(([name, { type }]) => (type === 'string' ? ` --${name} <${name}>` : ` [--${name}]`));
  io.out(`usage: twarrant ${command.name}${options.join('')}`);
  io.out('');
  io.out(`  ${command.summary}`);
}
