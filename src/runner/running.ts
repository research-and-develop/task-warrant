import type { ChildProcess } from 'node:child_process';
import type { Readable } from 'node:stream';

import type { Host, Start } from './host.ts';
import { startOnLinux } from './on-linux.ts';
import { startOnWindows } from './on-windows.ts';
import { within } from './within.ts';

/** A program with everything it starts. */
export interface Running {
  readonly child: ChildProcess & { readonly stdout: Readable; readonly stderr: Readable };
  /** Ends all of it at once. */
  stop(): void;
  /** After its end: ends what it left behind, and says whether that is gone. */
  isAllGone(): Promise<boolean>;
  /** False: whoever was to start it couldn't. */
  hasBegun(): boolean;
}

export interface Ran {
  readonly ended: 'by_itself' | 'stopped' | 'too_much_output';
  /** Null when it was ended from outside. */
  readonly exitCode: number | null;
  readonly output: Uint8Array;
  readonly errors: Uint8Array;
  /** False: something may still run. */
  readonly isAllGone: boolean;
}

/** After everything has ended, its output ends too, unless somebody still holds it. */
const CLOSING_MS = 2_000;

/** Runs it until nothing of it runs any more. Null: it can't be stopped here in every case, so it wasn't started. */
export async function run(start: Start, host: Host, signal: AbortSignal, maxBytes: number): Promise<Ran | null> {
  const running = await (host.platform === 'win32' ? startOnWindows(start, host) : startOnLinux(start, host));
  if (running === null) return null;
  const { child } = running;
  const [output, errors]: [Uint8Array[], Uint8Array[]] = [[], []];
  let [bytes, ended]: [number, Ran['ended']] = [0, 'by_itself'];
  const end = (why: Ran['ended']): void => {
    if (ended === 'by_itself') ended = why;
    running.stop();
  };
  const keepIn = (kept: Uint8Array[]) => (chunk: Uint8Array): void => {
    // Also after a stop: what got away may still write.
    if (bytes > maxBytes) return;
    kept.push(chunk);
    bytes += chunk.length;
    if (bytes > maxBytes) end('too_much_output');
  };
  child.stdout.on('data', keepIn(output));
  child.stderr.on('data', keepIn(errors));
  const closed = new Promise<true>((resolve) => {
    child.once('close', () => {
      resolve(true);
    });
  });
  const exited = new Promise<number | null>((resolve) => {
    child.once('error', () => {
      resolve(null);
    });
    child.once('exit', resolve);
  });
  const stop = (): void => {
    end('stopped');
  };
  signal.addEventListener('abort', stop, { once: true });
  // It may have come while the guard was started.
  if (signal.aborted) stop();
  const exitCode = await exited;
  signal.removeEventListener('abort', stop);
  const isGone = await running.isAllGone();
  const isClosed = (await within(closed, CLOSING_MS)) === true;
  child.stdout.destroy();
  child.stderr.destroy();
  if (!running.hasBegun() && ended === 'by_itself') return null;
  return { ended, exitCode: ended === 'by_itself' ? exitCode : null, output: Buffer.concat(output), errors: Buffer.concat(errors), isAllGone: isGone && isClosed };
}
