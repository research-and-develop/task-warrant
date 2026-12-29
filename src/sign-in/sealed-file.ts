/**
 * The one file of the sign-in. Its open part can be read by anybody who has the
 * file; the sealed part takes the password, and proves that the open part
 * belongs to it. There is no hash of the password: the seal opens, or it doesn't.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

import { parseJson } from '../kit/json/index.ts';
import { integer, list, literal, object, oneOf, type Schema, string, type TypeOf } from '../kit/schema/index.ts';
import { HARDEST } from './password.ts';

const CIPHER = 'aes-256-gcm';
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
export const MAX_FILE_BYTES = 256 * 1024;

const base64 = (maxLength: number) => string({ maxLength, pattern: '^[A-Za-z0-9+/]+={0,2}$', description: 'base64' });
const count = integer({ min: 0 });

const fileSchema = object({
  version: literal(1),
  memory_kib: integer({ min: 128, max: HARDEST.memoryKib }),
  passes: integer({ min: 1, max: HARDEST.passes }),
  lanes: integer({ min: 1, max: HARDEST.lanes }),
  salt: base64(64),
  second_factor: oneOf('on', 'off'),
  /** Since the last right one, each together with the right password. */
  wrong_codes: count,
  /** When the pause after them ends, by the clock of the computer. */
  paused_until: count,
  nonce: base64(64),
  sealed: base64(MAX_FILE_BYTES),
});
export type SealedFile = TypeOf<typeof fileSchema>;

const wholeSchema = object({ file: fileSchema, checksum: string({ maxLength: 64, pattern: '^[0-9a-f]{64}$', description: 'a checksum' }) });

const name = string({ maxLength: 100, pattern: '^[a-z0-9-]+$', description: 'an agent' });

const orNull = <T>(schema: Schema<T>): Schema<T | null> => ({
  jsonSchema: { anyOf: [schema.jsonSchema, { type: 'null' }] },
  parse: (value, path) => (value === null ? literal(null).parse(value, path) : schema.parse(value, path)),
});

const contentSchema = object({
  /** Of the authenticator app. Null: the second factor is off. */
  secret: orNull(base64(64)),
  /** Those not used yet. Whoever can read them here has the secret too, so hashing them would protect nothing. */
  recovery: list(string({ maxLength: 16, pattern: '^[A-Z2-7]{16}$', description: 'a recovery code' }), { maxItems: 100 }),
  /** Of the last code that was used. None up to it counts any more. */
  last_step: count,
  /** Who the last unlock was for. */
  agents: list(name, { maxItems: 1_000 }),
  /** Who any unlock was for. */
  known: list(name, { maxItems: 1_000 }),
});
export type Content = TypeOf<typeof contentSchema>;

type OpenPart = Omit<SealedFile, 'nonce' | 'sealed'>;

/** Always the same bytes for the same values. */
const openBytes = ({ version, memory_kib, passes, lanes, salt, second_factor, wrong_codes, paused_until }: OpenPart): Uint8Array =>
  Buffer.from(JSON.stringify([version, memory_kib, passes, lanes, salt, second_factor, wrong_codes, paused_until]));

/** A new nonce every time, so the key can stay the same until the password changes. */
export function seal(open: OpenPart, content: Content, key: Uint8Array): SealedFile {
  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv(CIPHER, key, nonce, { authTagLength: TAG_BYTES }).setAAD(openBytes(open));
  const sealed = Buffer.concat([cipher.update(JSON.stringify(content), 'utf8'), cipher.final(), cipher.getAuthTag()]);
  return { ...open, nonce: nonce.toString('base64'), sealed: sealed.toString('base64') };
}

/** Null: another password, or somebody changed the file and its checksum too. */
export function unseal(file: SealedFile, key: Uint8Array): Content | null {
  const [nonce, sealed] = [Buffer.from(file.nonce, 'base64'), Buffer.from(file.sealed, 'base64')];
  if (nonce.length !== NONCE_BYTES || sealed.length <= TAG_BYTES) return null;
  const decipher = createDecipheriv(CIPHER, key, nonce, { authTagLength: TAG_BYTES }).setAAD(openBytes(file)).setAuthTag(sealed.subarray(-TAG_BYTES));
  try {
    const text = Buffer.concat([decipher.update(sealed.subarray(0, -TAG_BYTES)), decipher.final()]).toString('utf8');
    const json = parseJson(text, { maxLength: MAX_FILE_BYTES, maxDepth: 4 });
    const content = contentSchema.parse(json.ok ? json.value : null);
    return content.ok ? content.value : null;
  } catch {
    return null;
  }
}

/** Only for accidents: whoever changes the file on purpose can make this anew. */
const checksumOf = (file: SealedFile): string => createHash('sha256').update(openBytes(file)).update(`${file.nonce} ${file.sealed}`).digest('hex');

export const bytesOf = (file: SealedFile): Uint8Array => Buffer.from(`${JSON.stringify({ file, checksum: checksumOf(file) })}\n`);

/** Null when it is damaged. Told apart from a wrong password, or the operator would search for that for ever. */
export function fileOf(bytes: Uint8Array): SealedFile | null {
  const json = parseJson(Buffer.from(bytes).toString('utf8'), { maxLength: MAX_FILE_BYTES, maxDepth: 4 });
  const whole = wholeSchema.parse(json.ok ? json.value : null);
  return whole.ok && whole.value.checksum === checksumOf(whole.value.file) ? whole.value.file : null;
}
