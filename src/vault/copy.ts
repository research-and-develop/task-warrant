/**
 * The file of a backup: one line that anybody can read, and behind it everything else, encrypted with the recovery key and bound to
 * that line. Public: contracts/v1/backup.md. So it can be opened without us.
 */
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

import { COPY_VERSION, type CopyHead, readHead, stateOf } from '../core/backup/head.ts';
import { parseJson } from '../kit/json/index.ts';
import { type BackupSetting, bookOf, toJson, type VaultContent } from './content.ts';
import { keyMark } from './recovery-key.ts';
import { MAX_VAULT_BYTES } from './sealed.ts';

const CIPHER = 'aes-256-gcm';
const [NONCE_BYTES, TAG_BYTES] = [12, 16];

/** `ready`: the checksum of this vault. `made`: a time in UTC. */
export function sealCopy(servers: VaultContent, { key, id, number }: Pick<BackupSetting, 'key' | 'id' | 'number'>, ready: string, made: string, computer: string): Uint8Array {
  const own = Buffer.from(key, 'base64');
  const head: CopyHead = { taskwarrant_backup: COPY_VERSION, vault: id, number, state: stateOf(ready), made, computer, key: keyMark(own) };
  const line = Buffer.from(`${JSON.stringify(head)}\n`);
  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv(CIPHER, own, nonce, { authTagLength: TAG_BYTES }).setAAD(line);
  // Neither the key nor the folder is in it.
  return Buffer.concat([line, nonce, cipher.update(toJson({ servers, backup: null }, 2), 'utf8'), cipher.final(), cipher.getAuthTag()]);
}

export type CopyProblem = 'no_backup' | 'newer' | 'other_key' | 'damaged';

export function openCopy(bytes: Uint8Array, key: Uint8Array): { readonly head: CopyHead; readonly servers: VaultContent } | CopyProblem {
  const all = Buffer.from(bytes);
  const read = readHead(all);
  if (typeof read === 'string') return read;
  const { head, end } = read;
  if (head.key !== keyMark(key)) return 'other_key';
  const servers = unsealed(all, end, key);
  return typeof servers === 'string' ? servers : { head, servers };
}

function unsealed(all: Buffer, end: number, key: Uint8Array): VaultContent | 'damaged' | 'newer' {
  const begin = end + NONCE_BYTES;
  if (all.length < begin + TAG_BYTES) return 'damaged';
  try {
    const decipher = createDecipheriv(CIPHER, key, all.subarray(end, begin), { authTagLength: TAG_BYTES }).setAAD(all.subarray(0, end)).setAuthTag(all.subarray(-TAG_BYTES));
    const text = Buffer.concat([decipher.update(all.subarray(begin, -TAG_BYTES)), decipher.final()]).toString('utf8');
    const json = parseJson(text, { maxLength: 2 * MAX_VAULT_BYTES, maxDepth: 8 });
    const book = json.ok ? bookOf(json.value) : null;
    if (book === 'newer') return book;
    return book === null ? 'damaged' : book.servers;
  } catch {
    return 'damaged';
  }
}
