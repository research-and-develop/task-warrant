/** A file that is there whole, the old one or the new one, whatever happens in between. */
import { closeSync, fsyncSync, openSync, renameSync, writeSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';

import { ON_WINDOWS } from './folder.ts';

const KEEP_TRYING_MS = 2_000;
const AGAIN_MS = 50;

/** False when it could not be kept, and then the old one is still there. On Windows a program that has it open is in the way (tried on 26.15.1). */
export async function keepBytes(file: string, bytes: Uint8Array, keepTryingMs = KEEP_TRYING_MS): Promise<boolean> {
  const giveUp = performance.now() + keepTryingMs;
  while (!replace(file, bytes)) {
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
