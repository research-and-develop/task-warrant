import { terminalSafe } from '../kit/text/index.ts';

/**
 * The only way a command writes to the terminal. One call is one line: anything
 * in it that could act on the terminal, a line break included, is escaped here,
 * so no command can forget to.
 */
export interface CliIo {
  out(line: string): void;
  err(line: string): void;
  /** The bell of the terminal, where there is one. The only control character that a command can send. */
  ring(): void;
  /** Whoever read the output is gone. Known only after something was written. */
  isUnread(): boolean;
}

export const processIo: CliIo = {
  out: (line) => {
    write(process.stdout, line);
  },
  err: (line) => {
    write(process.stderr, line);
  },
  ring: () => {
    if (process.stdout.isTTY) process.stdout.write('\u{7}');
  },
  isUnread: () => process.stdout.errored !== null,
};

/** Whoever read this may be gone, as in `twarrant --help | head -1`. That is no error, and Node would print its own text about it. */
function write(stream: NodeJS.WriteStream, line: string): void {
  if (stream.listenerCount('error') === 0) stream.on('error', () => {});
  stream.write(`${terminalSafe(line)}\n`);
}
