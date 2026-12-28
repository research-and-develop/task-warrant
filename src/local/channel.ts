import type { TLSSocket } from 'node:tls';

/** One proven, encrypted connection. */
export interface Channel {
  /** Resolves when the bytes are on their way. */
  write(bytes: Uint8Array): Promise<void>;
  /** Lets go what was written, for a moment, then ends it. */
  close(): void;
}

export interface ChannelEvents {
  bytes(chunk: Uint8Array): void;
  /** Once. Nothing comes after it. */
  closed(): void;
}

const LAST_BYTES_MS = 1_000;

export const channelOver = (socket: TLSSocket): Channel => ({
  write: (bytes) =>
    new Promise((resolve, reject) => {
      socket.write(bytes, (error) => {
        if (error) reject(error);
        else resolve();
      });
    }),
  close() {
    if (socket.destroyed) return;
    socket.end();
    const timer = setTimeout(() => socket.destroy(), LAST_BYTES_MS);
    socket.once('close', () => {
      clearTimeout(timer);
    });
  },
});
