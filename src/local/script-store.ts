/** Copies of the trusted scripts, each under its checksum, in the folder of the service. What they mean is none of our business here. */
import { closeSync, fstatSync, mkdirSync, openSync, readdirSync, readSync, unlinkSync } from 'node:fs';
import path from 'node:path';

import type { DataFolder } from './folder.ts';
import { keepBytes } from './keep-bytes.ts';

export interface ScriptStore {
  /** Null when it is missing or can't be read. Whoever asks compares the checksum. */
  read(checksum: string): Uint8Array | null;
  keep(checksum: string, bytes: Uint8Array): Promise<boolean>;
  /** Which list counts, for whoever can't see the sign-in. Only a hint: nothing proves it. */
  readonly pointed: string | null;
  /** Null: there is none. */
  point(checksum: string | null): Promise<boolean>;
  /** Removes all others. What can't be removed stays, and does no harm. */
  keepOnly(checksums: ReadonlySet<string>): void;
}

const CHECKSUM = /^[0-9a-f]{64}$/;
const POINTER = 'list';
/** More than any of them has. A longer one is cut off here, and then its checksum is wrong. */
const MAX_BYTES = 1024 * 1024;

export function scriptStore({ path: folder }: DataFolder): ScriptStore {
  const place = path.join(folder, 'scripts');
  const at = (name: string): string => path.join(place, name);
  const keep = async (name: string, bytes: Uint8Array): Promise<boolean> => {
    try {
      mkdirSync(place, { recursive: true, mode: 0o700 });
    } catch {
      return false;
    }
    return keepBytes(at(name), bytes);
  };
  return {
    read: (checksum) => (CHECKSUM.test(checksum) ? bytesOf(at(checksum)) : null),
    keep,
    get pointed() {
      const name = Buffer.from(bytesOf(at(POINTER)) ?? []).toString('latin1').trim();
      return CHECKSUM.test(name) ? name : null;
    },
    async point(checksum) {
      if (checksum !== null) return keep(POINTER, Buffer.from(`${checksum}\n`));
      remove(at(POINTER));
      return true;
    },
    keepOnly(checksums) {
      for (const name of namesIn(place)) if (name !== POINTER && !checksums.has(name)) remove(at(name));
    },
  };
}

function bytesOf(file: string): Uint8Array | null {
  let descriptor: number | null = null;
  try {
    descriptor = openSync(file, 'r');
    const stats = fstatSync(descriptor);
    if (!stats.isFile()) return null;
    const bytes = new Uint8Array(Math.min(stats.size, MAX_BYTES));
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

function remove(file: string): void {
  try {
    unlinkSync(file);
  } catch {
    // Somebody has it open, or it is a folder that isn't ours.
  }
}
