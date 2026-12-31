/** Where the sign-in is kept. What is in it is none of our business here: only that it is whole, and ours alone. */
import { closeSync, fstatSync, openSync, readSync } from 'node:fs';
import path from 'node:path';

import type { DataFolder } from './folder.ts';
import { keepBytes } from './keep-bytes.ts';
import { codeOf, LocalProblem } from './problem.ts';

const placeOf = ({ path: folder }: DataFolder): string => path.join(folder, 'sign-in');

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

/** False when it could not be kept, and then the old one is still there. */
export const keepSignIn = (folder: DataFolder, bytes: Uint8Array, keepTryingMs?: number): Promise<boolean> => keepBytes(placeOf(folder), bytes, keepTryingMs);
