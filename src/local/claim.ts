import { randomInt } from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as pause } from 'node:timers/promises';

import type { DataFolder } from './folder.ts';

export interface Claim {
  release(): void;
}

const TRIES = 12;

/**
 * Makes this the only service of the folder, or gives null when another one is.
 * Two of them could each look healthy while a lock reaches only one. The system
 * itself frees an SQLite lock when its process dies, however that happens, so
 * nothing is left behind that somebody would have to judge.
 */
export async function claimFolder(folder: DataFolder): Promise<Claim | null> {
  for (let tried = 0; tried < TRIES; tried++) {
    // Several that start at the same moment can all fail once. So they don't try again together.
    if (tried > 0) await pause(randomInt(20, 120));
    const claim = claimOnce(path.join(folder.path, 'service.lock'));
    if (claim !== null) return claim;
  }
  return null;
}

function claimOnce(file: string): Claim | null {
  const database = new DatabaseSync(file, { timeout: 0 });
  try {
    database.exec('BEGIN EXCLUSIVE');
    return { release: () => { database.close(); } };
  } catch (error) {
    database.close();
    if (isBusy(error)) return null;
    throw error;
  }
}

const SQLITE_BUSY = 5;
const isBusy = (error: unknown): boolean => error instanceof Error && 'errcode' in error && error.errcode === SQLITE_BUSY;
