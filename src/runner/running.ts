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

/** Stopped before it did anything. */
const NEVER_BEGAN: Ran = { ended: 'stopped', exitCode: null, output: new Uint8Array(), errors: new Uint8Array(), isAllGone: true };

/** After everything has ended, its output ends too, unless somebody still holds it. */
const CLOSING_MS = 2_000;

/** Runs it until nothing of it runs any more, and doesn't start it when it was stopped before. Null: it can't be stopped here in every case, so it wasn't started. */
export async function run(start: Start, host: Host, signal: AbortSignal, maxBytes: number): Promise<Ran | null> {
  // It may have come while the folder was made.
  if (signal.aborted) return NEVER_BEGAN;
  const running = await (host.platform === 'win32' ? startOnWindows(start, host) : startOnLinux(start, host, signal));
  if (running === null) return signal.aborted ? NEVER_BEGAN : null;
  const { child } = running;
  // Without these a program that can't start could end the service: Node throws what nobody listens to.
  for (const stream of [child.stdout, child.stderr]) stream.on('error', () => {});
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
  // It may have come while it was started.
  if (signal.aborted) stop();
  const exitCode = await exited;
  signal.removeEventListener('abort', stop);
  const isGone = await running.isAllGone();
  const isClosed = (await within(closed, CLOSING_MS)) === true;
  child.stdout.destroy();
  child.stderr.destroy();
  // A script could remove the sign that it has begun, but not what it printed.
  if (!running.hasBegun() && ended === 'by_itself' && output.length === 0) return null;
  return { ended, exitCode: ended === 'by_itself' ? exitCode : null, output: Buffer.concat(output), errors: Buffer.concat(errors), isAllGone: isGone && isClosed };
}
