/** What opens a backup: 256 random bits, as text that somebody can keep, copy and, if it has to be, type. */
import { createHash, randomBytes } from 'node:crypto';

import { base32, fromBase32 } from '../kit/base32/index.ts';

const KEY_BYTES = 32;
const [KEY_LETTERS, CHECK_LETTERS] = [52, 4];

export const newRecoveryKey = (): Uint8Array => randomBytes(KEY_BYTES);

/** Only to find a mistake. */
const checkOf = (key: Uint8Array): string => base32(createHash('sha256').update(key).digest()).slice(0, CHECK_LETTERS);

/** 14 groups of four. The last one is the check. */
export const recoveryText = (key: Uint8Array): string => `${base32(key)}${checkOf(key)}`.replaceAll(/(.{4})(?=.)/g, '$1-');

/** Null: something in it is wrong. Spaces, lines and small letters don't matter. */
export function readRecoveryKey(text: string): Uint8Array | null {
  const letters = text.replaceAll(/[\s-]/g, '').toUpperCase();
  const key = letters.length === KEY_LETTERS + CHECK_LETTERS ? fromBase32(letters.slice(0, KEY_LETTERS)) : null;
  // Compared as a whole: the last letter has bits that no byte uses.
  return key !== null && `${base32(key)}${checkOf(key)}` === letters ? key : null;
}

/** Says which key a file wants, and nothing about it. */
export const keyMark = (key: Uint8Array): string => createHash('sha256').update('taskwarrant recovery key\n').update(key).digest('hex').slice(0, 16);
