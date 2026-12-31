import type { CliProcess } from '../../../src/cli/command.ts';
import type { CliIo } from '../../../src/cli/io.ts';

/** A CliIo that keeps the lines, as the command wrote them. */
export function bufferIo(): CliIo & { readonly stdout: string[]; readonly stderr: string[]; readonly state: { rings: number; isUnread: boolean } } {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const state = { rings: 0, isUnread: false };
  return { stdout, stderr, state, ring: () => { state.rings += 1; }, isUnread: () => state.isUnread, out: (line) => void stdout.push(line), err: (line) => void stderr.push(line) };
}

const refuse = (): never => {
  throw new Error('this command has no business with the raw streams');
};

/** A process for a command that only prints. */
export const printing = (io: CliIo): CliProcess => ({
  io,
  script: '/opt/task warrant/dist/cli/index.js',
  terminal: () => null,
  browser: async () => false,
  runScript: refuse,
  interrupted: refuse,
  stdio: { read: refuse, stopReading: refuse, write: refuse, onUncaught: refuse, kill: refuse },
});
