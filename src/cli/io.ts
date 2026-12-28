import { terminalSafe } from '../core/text/terminal-safe.ts';

/**
 * The only way a command writes to the terminal. One call is one line: anything
 * in it that could act on the terminal, a line break included, is escaped here,
 * so no command can forget to.
 */
export interface CliIo {
  out(line: string): void;
  err(line: string): void;
}

export const processIo: CliIo = {
  out: (line) => void process.stdout.write(`${terminalSafe(line)}\n`),
  err: (line) => void process.stderr.write(`${terminalSafe(line)}\n`),
};
