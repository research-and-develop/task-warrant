/**
 * The vault as bytes: one encrypted file. Its key is random and stands in the seal of the sign-in, with the checksum of the
 * one file that counts. So it takes the password to open it, and an old file that is put back counts for nothing.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

import { parseJson } from '../kit/json/index.ts';
import { bookOf, toJson, type VaultBook } from './content.ts';

const CIPHER = 'aes-256-gcm';
const [KEY_BYTES, NONCE_BYTES, TAG_BYTES] = [32, 12, 16];
/** Says what it is, and that it is the first of its kind. Bound to what is sealed. */
const HEAD = Buffer.from('taskwarrant-vault-1\n');
/** In all: far more than 200 servers with a few passwords each. */
export const MAX_VAULT_BYTES = 4 * 1024 * 1024;

/** What the seal of the sign-in says about the vault. */
export interface VaultMark {
  /** In Base64. */
  readonly key: string;
  readonly checksum: string;
}

export interface SealedVault {
  readonly mark: VaultMark;
  readonly bytes: Uint8Array;
}

export const checksumOf = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

/** `key`: that of the vault before, or null for the first one. Null: it would be too large. */
export function sealVault(book: VaultBook, key: string | null): SealedVault | null {
  const own = key === null ? randomBytes(KEY_BYTES) : Buffer.from(key, 'base64');
  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv(CIPHER, own, nonce, { authTagLength: TAG_BYTES }).setAAD(HEAD);
  const bytes = Buffer.concat([HEAD, nonce, cipher.update(toJson(book), 'utf8'), cipher.final(), cipher.getAuthTag()]);
  return bytes.length > MAX_VAULT_BYTES ? null : { mark: { key: own.toString('base64'), checksum: checksumOf(bytes) }, bytes };
}

/** Null: it isn't there, or not the one that counts. `newer`: a later TaskWarrant wrote it, and that is no damage. */
export function openVault(bytes: Uint8Array | null, { key, checksum }: VaultMark): VaultBook | 'newer' | null {
  const own = Buffer.from(key, 'base64');
  if (bytes === null || own.length !== KEY_BYTES || checksumOf(bytes) !== checksum) return null;
  const all = Buffer.from(bytes);
  const begin = HEAD.length + NONCE_BYTES;
  if (all.length < begin + TAG_BYTES || !all.subarray(0, HEAD.length).equals(HEAD)) return null;
  try {
    const decipher = createDecipheriv(CIPHER, own, all.subarray(HEAD.length, begin), { authTagLength: TAG_BYTES }).setAAD(HEAD).setAuthTag(all.subarray(-TAG_BYTES));
    const text = Buffer.concat([decipher.update(all.subarray(begin, -TAG_BYTES)), decipher.final()]).toString('utf8');
    const json = parseJson(text, { maxLength: MAX_VAULT_BYTES, maxDepth: 8 });
    return json.ok ? bookOf(json.value) : null;
  } catch {
    return null;
  }
}
