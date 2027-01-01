/** Copies of the trusted scripts, each under its checksum. */
import path from 'node:path';

import { bytesOf, CHECKSUM, checksumStore, type ChecksumStore, keepIn, remove } from './by-checksum.ts';
import type { DataFolder } from './folder.ts';

export interface ScriptStore extends ChecksumStore {
  /** Which list counts, for whoever can't see the sign-in. Only a hint: nothing proves it. */
  readonly pointed: string | null;
  /** Null: there is none. */
  point(checksum: string | null): Promise<boolean>;
}

const POINTER = 'list';
const MAX_BYTES = 1024 * 1024;

export function scriptStore(folder: DataFolder): ScriptStore {
  const { place, read, keep, keepOnly, drop } = checksumStore(folder, 'scripts', MAX_BYTES);
  const pointer = path.join(place, POINTER);
  return {
    read,
    keep,
    keepOnly,
    drop,
    get pointed() {
      const name = Buffer.from(bytesOf(pointer, MAX_BYTES) ?? []).toString('latin1').trim();
      return CHECKSUM.test(name) ? name : null;
    },
    async point(checksum) {
      if (checksum !== null) return keepIn(place, POINTER, Buffer.from(`${checksum}\n`));
      remove(pointer);
      return true;
    },
  };
}
