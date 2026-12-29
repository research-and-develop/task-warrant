import { argon2, randomBytes } from 'node:crypto';

import { MAX_PASSWORD, MIN_PASSWORD } from '../core/operator/desk.ts';

/** For Argon2id. They stand in the file, so that they can grow without making an old file useless. */
export interface HardSettings {
  readonly memoryKib: number;
  readonly passes: number;
  readonly lanes: number;
}

/** Twice what RFC 9106 recommends where memory is short. 0.1 to 0.2 seconds on a desktop of 2026. */
export const HARD: HardSettings = { memoryKib: 128 * 1024, passes: 3, lanes: 4 };

/** Read from a file that others may have changed: with more than this Linux may kill the service (tried with 2 TiB). */
export const HARDEST: HardSettings = { memoryKib: 1024 * 1024, passes: 10, lanes: 16 };

const KEY_BYTES = 32;

export const newSalt = (): Uint8Array => randomBytes(16);

/** One form for texts that look the same: a keyboard decides whether "ä" is one character or two. */
const oneForm = (password: string): string => password.normalize('NFC');

/** Counted in characters, as a person does. */
export const isGoodPassword = (password: string): boolean => {
  const { length } = [...oneForm(password)];
  return length >= MIN_PASSWORD && length <= MAX_PASSWORD;
};

/** Takes its time outside the event loop, so a lock gets through meanwhile. */
export function keyOf(password: string, salt: Uint8Array, { memoryKib, passes, lanes }: HardSettings): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    argon2('argon2id', { message: oneForm(password), nonce: salt, memory: memoryKib, passes, parallelism: lanes, tagLength: KEY_BYTES }, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}
