import type { CliCommand } from './command.ts';
import type { CliIo } from './io.ts';

/** Where the name of an option doesn't say what to write there. */
const VALUES: Readonly<Record<string, string>> = { data: 'folder', for: '30m|8h|90d|never', since: 'time', before: 'time', last: 'number', client: 'name', only: 'script,script', on: 'server,server' };

export function printUsage(io: CliIo, commands: readonly CliCommand[]): void {
  io.out('TaskWarrant: time-limited grants for AI agents that run scripts on servers');
  io.out('');
  io.out('usage: twarrant <command> [options]');
  io.out('');
  const width = Math.max(...commands.map(({ name }) => name.length), '--help'.length);
  for (const command of commands) io.out(`  ${command.name.padEnd(width)}  ${command.summary}`);
  io.out('');
  io.out(`  ${'--help'.padEnd(width)}  show this help, or the help of a command`);
  io.out('');
  io.out('For AI agents, and whoever writes a script for them: twarrant help scripts');
  io.out('For AI agents that look after servers:               twarrant help servers');
}

export function printCommandUsage(io: CliIo, title: string, command: CliCommand): void {
  const options = Object.entries(command.options).map(([name, { type }]) => ` [--${name}${type === 'string' ? ` <${VALUES[name] ?? name}>` : ''}]`);
  io.out(`usage: ${title}${command.takes === undefined ? '' : ` ${command.takes}`}${options.join('')}`);
  io.out('');
  io.out(`  ${command.summary}`);
}
