/** Where the sign-in is kept. What is in it is none of our business here: only that it is whole, and ours alone. */
import { closeSync, fstatSync, fsyncSync, openSync, readSync, renameSync, writeSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';

import { type DataFolder, ON_WINDOWS } from './folder.ts';
import { codeOf, LocalProblem } from './problem.ts';

const placeOf = ({ path: folder }: DataFolder): string => path.join(folder, 'sign-in');

const KEEP_TRYING_MS = 2_000;
const AGAIN_MS = 50;

/** Much more than it ever has. A longer one is cut off here, and then nobody can take it for whole. */
const MAX_BYTES = 1024 * 1024;

/** The bytes, or null when there is no file. One that can't be read must not look like none: anybody could set up anew. */
export function readSignIn(folder: DataFolder): Uint8Array | null {
  const file = placeOf(folder);
  let descriptor: number | null = null;
  try {
    descriptor = openSync(file, 'r');
    const stats = fstatSync(descriptor);
    if (!stats.isFile()) throw new LocalProblem(`${file} is not a file`);
    const bytes = new Uint8Array(Math.min(stats.size, MAX_BYTES));
    return bytes.subarray(0, readSync(descriptor, bytes));
  } catch (error) {
    if (error instanceof LocalProblem) throw error;
    if (codeOf(error) === 'ENOENT') return null;
    throw new LocalProblem(`the sign-in ${file} can't be read (${codeOf(error) ?? 'unknown reason'})`);
  } finally {
    if (descriptor !== null) closeSync(descriptor);
  }
}

/** False when it could not be kept, and then the old one is still there. On Windows a program that has it open is in the way (tried on 26.15.1). */
export async function keepSignIn(folder: DataFolder, bytes: Uint8Array, keepTryingMs = KEEP_TRYING_MS): Promise<boolean> {
  const giveUp = performance.now() + keepTryingMs;
  while (!replace(placeOf(folder), bytes)) {
    if (performance.now() >= giveUp) return false;
    await pause(AGAIN_MS);
  }
  return true;
}

/** On the disk first, and then in its place: a crash leaves the old one or the new one, never half of it. */
function replace(file: string, bytes: Uint8Array): boolean {
  let descriptor: number | null = null;
  try {
    descriptor = openSync(`${file}.new`, 'w', 0o600);
    if (writeSync(descriptor, bytes) !== bytes.length) return false;
    fsyncSync(descriptor);
    closeSync(descriptor);
    descriptor = null;
    renameSync(`${file}.new`, file);
    // The new one is there from here on, so nobody may hear that the old one still counts.
    if (!ON_WINDOWS) keepName(path.dirname(file));
    return true;
  } catch {
    return false;
  } finally {
    if (descriptor !== null) closeSync(descriptor);
  }
}

/** Linux keeps the name of a file apart from it. Without this a power cut could bring back a code that was used. */
function keepName(folder: string): void {
  let descriptor: number | null = null;
  try {
    descriptor = openSync(folder, 'r');
    fsyncSync(descriptor);
  } catch {
    // Then only a power cut in the next seconds can bring the old one back.
  } finally {
    if (descriptor !== null) closeSync(descriptor);
  }
}
