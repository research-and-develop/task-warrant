import { write } from 'node:fs';

/** The raw bytes of this process, for a command that speaks a protocol. Anything a person reads goes through CliIo. */
export interface Stdio {
  /** `onEnd` comes at least once: the other side closed, or reading failed. */
  read(onBytes: (bytes: Uint8Array) => void, onEnd: () => void): void;
  stopReading(): void;
  /** Resolves when all bytes are out. One call at a time. */
  write(bytes: Uint8Array): Promise<void>;
  /** Replaces Node's own report of an error nobody caught, which would print its text. */
  onUncaught(run: () => void): void;
  /** Ends this process now. The only way out while a write is stuck: a normal exit waits for it (tried on Node 26.15.1). */
  kill(): void;
}

export const stdioOf = (host: Pick<NodeJS.Process, 'stdin' | 'on' | 'kill' | 'pid'>): Stdio => ({
  read(onBytes, onEnd) {
    host.stdin.on('data', onBytes).on('error', onEnd).on('end', onEnd).on('close', onEnd);
  },
  stopReading: () => void host.stdin.destroy(),
  write: (bytes) => writeAll(bytes),
  onUncaught: (run) => void host.on('uncaughtException', run),
  kill: () => void host.kill(host.pid, 'SIGKILL'),
});

const STDOUT = 1;
const RETRY_MS = 10;

type Write = (fd: number, bytes: Uint8Array, offset: number, length: number, position: null, done: (error: NodeJS.ErrnoException | null, written: number) => void) => void;

/**
 * Not Node's own stream: on Windows that freezes the whole process, timers and
 * all, while the reader doesn't read. This waits outside the event loop. A pipe
 * that the other side made non-blocking says EAGAIN when it is full.
 */
export function writeAll(bytes: Uint8Array, use: Write = write): Promise<void> {
  return new Promise((resolve, reject) => {
    const from = (offset: number) => {
      use(STDOUT, bytes, offset, bytes.length - offset, null, (error, written) => {
        if (error?.code === 'EAGAIN') setTimeout(from, RETRY_MS, offset);
        else if (error) reject(error);
        else if (offset + written < bytes.length) from(offset + written);
        else resolve();
      });
    };
    from(0);
  });
}
