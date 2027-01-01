/** Files that lie under their own checksum, in one folder of the service. What they mean is none of our business here. */
import { closeSync, fstatSync, mkdirSync, openSync, readdirSync, readSync, unlinkSync } from 'node:fs';
import path from 'node:path';

import type { DataFolder } from './folder.ts';
import { keepBytes } from './keep-bytes.ts';

export interface ChecksumStore {
  /** Null when it is missing or can't be read. Whoever asks compares the checksum. */
  read(checksum: string): Uint8Array | null;
  keep(checksum: string, bytes: Uint8Array): Promise<boolean>;
  drop(checksum: string): void;
  /** Removes all others. What can't be removed stays, and does no harm. */
  keepOnly(checksums: ReadonlySet<string>): void;
}

/** Copies for a backup that lie ready for the command, and the one that it brings back. */
export const [OUTBOX, INBOX] = ['outbox', 'inbox'] as const;

export const CHECKSUM = /^[0-9a-f]{64}$/;

/** `maxBytes`: more than any of them has. A longer one is cut off here, and then its checksum is wrong. */
export function checksumStore({ path: folder }: DataFolder, name: string, maxBytes: number): ChecksumStore & { readonly place: string } {
  const place = path.join(folder, name);
  return {
    place,
    read: (checksum) => (CHECKSUM.test(checksum) ? bytesOf(path.join(place, checksum), maxBytes) : null),
    keep: async (checksum, bytes) => CHECKSUM.test(checksum) && keepIn(place, checksum, bytes),
    drop(checksum) {
      if (CHECKSUM.test(checksum)) remove(path.join(place, checksum));
    },
    keepOnly(checksums) {
      for (const file of namesIn(place)) if (isOurs(file) && !checksums.has(file)) remove(path.join(place, file));
    },
  };
}

/** A copy that a crash left half written too. */
const isOurs = (file: string): boolean => CHECKSUM.test(file.replace(/\.new$/, ''));

export async function keepIn(place: string, name: string, bytes: Uint8Array): Promise<boolean> {
  try {
    mkdirSync(place, { recursive: true, mode: 0o700 });
  } catch {
    return false;
  }
  return keepBytes(path.join(place, name), bytes);
}

export function bytesOf(file: string, maxBytes: number): Uint8Array | null {
  let descriptor: number | null = null;
  try {
    descriptor = openSync(file, 'r');
    const stats = fstatSync(descriptor);
    if (!stats.isFile()) return null;
    const bytes = new Uint8Array(Math.min(stats.size, maxBytes));
    return bytes.subarray(0, readSync(descriptor, bytes));
  } catch {
    return null;
  } finally {
    if (descriptor !== null) closeSync(descriptor);
  }
}

function namesIn(place: string): readonly string[] {
  try {
    return readdirSync(place);
  } catch {
    return [];
  }
}

export function remove(file: string): void {
  try {
    unlinkSync(file);
  } catch {
    // Somebody has it open, or it is a folder that isn't ours.
  }
}
