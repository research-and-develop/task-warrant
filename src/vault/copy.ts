/**
 * The file of a backup: one line that anybody can read, and behind it everything else, encrypted with the recovery key and bound to
 * that line. Public: contracts/v1/backup.md. So it can be opened without us.
 */
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

import { copyName, MAX_COPIES } from '../core/backup/copies.ts';
import { parseJson } from '../kit/json/index.ts';
import { integer, literal, object, record, string, type TypeOf } from '../kit/schema/index.ts';
import { isUtcTime } from '../kit/time/index.ts';
import { type BackupSetting, bookOf, toJson, type VaultContent } from './content.ts';
import { keyMark } from './recovery-key.ts';
import { MAX_VAULT_BYTES } from './sealed.ts';

const CIPHER = 'aes-256-gcm';
const [NONCE_BYTES, TAG_BYTES, MAX_HEAD_BYTES] = [12, 16, 1_000];
const VERSION = 1;
const NEW_LINE = 10;

const headSchema = object({
  taskwarrant_backup: literal(VERSION),
  vault: string({ maxLength: 8, pattern: '^[0-9a-f]{8}$', description: 'an id' }),
  number: integer({ min: 1, max: MAX_COPIES }),
  made: string({ maxLength: 24, pattern: '^[0-9TZ:.-]+$', description: 'a time' }),
  computer: string({ maxLength: 32, pattern: '^[a-z0-9-]*$', description: 'a name' }),
  key: string({ maxLength: 16, pattern: '^[0-9a-f]{16}$', description: 'the mark of a key' }),
});
export type CopyHead = TypeOf<typeof headSchema>;

export const fileNameOf = ({ vault, number, made }: Pick<CopyHead, 'vault' | 'number' | 'made'>): string => copyName({ id: vault, number, day: made.slice(0, 10) });

/** `made`: a time in UTC. */
export function sealCopy(servers: VaultContent, { key, id, number }: Pick<BackupSetting, 'key' | 'id' | 'number'>, made: string, computer: string): Uint8Array {
  const own = Buffer.from(key, 'base64');
  const head: CopyHead = { taskwarrant_backup: VERSION, vault: id, number, made, computer, key: keyMark(own) };
  const line = Buffer.from(`${JSON.stringify(head)}\n`);
  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv(CIPHER, own, nonce, { authTagLength: TAG_BYTES }).setAAD(line);
  // Neither the key nor the folder is in it.
  return Buffer.concat([line, nonce, cipher.update(toJson({ servers, backup: null }, 2), 'utf8'), cipher.final(), cipher.getAuthTag()]);
}

/** `no_backup`: something else. `newer`: a later TaskWarrant made it. */
export type CopyProblem = 'no_backup' | 'newer' | 'other_key' | 'damaged';

/** The line that anybody can read. Nothing proves it before the rest was opened. */
function readHead(all: Buffer): { readonly head: CopyHead; readonly end: number } | Exclude<CopyProblem, 'other_key'> {
  const end = all.subarray(0, MAX_HEAD_BYTES).indexOf(NEW_LINE) + 1;
  const json = parseJson(all.subarray(0, end).toString('utf8'), { maxLength: MAX_HEAD_BYTES, maxDepth: 2 });
  const read = record().parse(json.ok ? json.value : null);
  const version = read.ok ? read.value['taskwarrant_backup'] : undefined;
  if (typeof version === 'number' && version > VERSION) return 'newer';
  const head = headSchema.parse(read.ok ? read.value : null);
  if (!head.ok || !isUtcTime(head.value.made)) return typeof version === 'number' ? 'damaged' : 'no_backup';
  return { head: head.value, end };
}

export function headOf(bytes: Uint8Array): CopyHead | null {
  const read = readHead(Buffer.from(bytes));
  return typeof read === 'string' ? null : read.head;
}

export function openCopy(bytes: Uint8Array, key: Uint8Array): { readonly head: CopyHead; readonly servers: VaultContent } | CopyProblem {
  const all = Buffer.from(bytes);
  const read = readHead(all);
  if (typeof read === 'string') return read;
  const { head, end } = read;
  if (head.key !== keyMark(key)) return 'other_key';
  const servers = unsealed(all, end, key);
  return servers === null ? 'damaged' : { head, servers };
}

function unsealed(all: Buffer, end: number, key: Uint8Array): VaultContent | null {
  const begin = end + NONCE_BYTES;
  if (all.length < begin + TAG_BYTES) return null;
  try {
    const decipher = createDecipheriv(CIPHER, key, all.subarray(end, begin), { authTagLength: TAG_BYTES }).setAAD(all.subarray(0, end)).setAuthTag(all.subarray(-TAG_BYTES));
    const text = Buffer.concat([decipher.update(all.subarray(begin, -TAG_BYTES)), decipher.final()]).toString('utf8');
    const json = parseJson(text, { maxLength: 2 * MAX_VAULT_BYTES, maxDepth: 8 });
    const book = json.ok ? bookOf(json.value) : null;
    return book === null || book === 'newer' ? null : book.servers;
  } catch {
    return null;
  }
}
