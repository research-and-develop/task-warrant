/**
 * The one file of the sign-in. Its open part can be read by anybody who has the
 * file; the sealed part takes the password, and proves that the open part
 * belongs to it. There is no hash of the password: the seal opens, or it doesn't.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

import { MAX_PASSKEYS, PASSKEY_NAME } from '../core/operator/desk.ts';
import { parseJson } from '../kit/json/index.ts';
import { integer, list, literal, object, oneOf, orNull, record, type Schema, string, type TypeOf } from '../kit/schema/index.ts';
import { passkeyId } from './passkey.ts';
import { HARDEST } from './password.ts';

const CIPHER = 'aes-256-gcm';
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
export const MAX_FILE_BYTES = 256 * 1024;

const base64 = (maxLength: number) => string({ maxLength, pattern: '^[A-Za-z0-9+/]+={0,2}$', description: 'base64' });
const count = integer({ min: 0 });
const onOff = oneOf('on', 'off');

const hard = {
  memory_kib: integer({ min: 128, max: HARDEST.memoryKib }),
  passes: integer({ min: 1, max: HARDEST.passes }),
  lanes: integer({ min: 1, max: HARDEST.lanes }),
  salt: base64(64),
};
const wrong = {
  /** Since the last right one, each together with the right password. */
  wrong_codes: count,
  /** When the pause after them ends, by the clock of the computer. */
  paused_until: count,
};
const sealed = { nonce: base64(64), sealed: base64(MAX_FILE_BYTES) };

const first = object({ version: literal(1), ...hard, second_factor: onOff, ...wrong, ...sealed });
/** Only while there is a passkey. So whoever has none can go back to a TaskWarrant that knows only the first. */
const second = object({
  version: literal(2),
  ...hard,
  app: onOff,
  /** Their ids, which are random. A browser wants them before anybody has signed in. */
  passkeys: list(passkeyId, { maxItems: MAX_PASSKEYS }),
  ...wrong,
  /** They cause no pause: nobody can guess one. */
  wrong_passkeys: count,
  ...sealed,
});
const checksum = string({ maxLength: 64, pattern: '^[0-9a-f]{64}$', description: 'a checksum' });
/** Only once a script is trusted. The checksum is that of the list of all of them: readable for everybody, and changed only with the password. */
const third = object({
  version: literal(3),
  ...hard,
  app: onOff,
  passkeys: list(passkeyId, { maxItems: MAX_PASSKEYS }),
  scripts: checksum,
  ...wrong,
  wrong_passkeys: count,
  ...sealed,
});
/** Only once there is a vault. Its checksum is readable, so that leftovers can be told from the one that counts. Its key is sealed. */
const fourth = object({
  version: literal(4),
  ...hard,
  app: onOff,
  passkeys: list(passkeyId, { maxItems: MAX_PASSKEYS }),
  scripts: orNull(checksum),
  vault: checksum,
  ...wrong,
  wrong_passkeys: count,
  ...sealed,
});
export type SealedFile = TypeOf<typeof first> | TypeOf<typeof second> | TypeOf<typeof third> | TypeOf<typeof fourth>;
type OpenPart = Omit<TypeOf<typeof first>, 'nonce' | 'sealed'> | Omit<TypeOf<typeof second>, 'nonce' | 'sealed'> | Omit<TypeOf<typeof third>, 'nonce' | 'sealed'> | Omit<TypeOf<typeof fourth>, 'nonce' | 'sealed'>;

const versionOf = (value: unknown): unknown => {
  const parsed = record().parse(value);
  return parsed.ok ? parsed.value['version'] : undefined;
};
const schemaOf = (version: unknown): Schema<SealedFile> => (version === 4 ? fourth : version === 3 ? third : version === 2 ? second : first);
const fileSchema: Schema<SealedFile> = { jsonSchema: {}, parse: (value, path) => schemaOf(versionOf(value)).parse(value, path) };

const wholeSchema = object({ file: fileSchema, checksum });

const name = string({ maxLength: 100, pattern: '^[a-z0-9-]+$', description: 'an agent' });

const passkey = object({
  id: passkeyId,
  name: string({ maxLength: 32, pattern: PASSKEY_NAME.source, description: 'a name' }),
  /** When it was added, in milliseconds since 1970. */
  added: integer({ min: 0, max: 8_640_000_000_000_000 }),
  algorithm: oneOf('ES256', 'Ed25519', 'RS256'),
  key: base64(1_400),
});
export type Passkey = TypeOf<typeof passkey>;

const contentSchema = object({
  /** Of the authenticator app. Null: there is none. */
  secret: orNull(base64(64)),
  /** Those not used yet. Whoever can read them here has the secret too, so hashing them would protect nothing. */
  recovery: list(string({ maxLength: 16, pattern: '^[A-Z2-7]{16}$', description: 'a recovery code' }), { maxItems: 100 }),
  /** Of the last code that was used. None up to it counts any more. */
  last_step: count,
  /** Who the last unlock was for. */
  agents: list(name, { maxItems: 1_000 }),
  /** Who any unlock was for. */
  known: list(name, { maxItems: 1_000 }),
  /** Version 1 has no such field. */
  passkeys: list(passkey, { maxItems: MAX_PASSKEYS }),
  /** Null: no script was ever trusted, as in versions 1 and 2. */
  scripts: orNull(checksum),
  /** Null: there never was one, as in versions 1 to 3. */
  vault: orNull(object({ key: base64(64), checksum })),
});
export type Content = TypeOf<typeof contentSchema>;

type Counts = Pick<TypeOf<typeof second>, 'wrong_codes' | 'paused_until' | 'wrong_passkeys'>;
export const NONE_WRONG: Counts = { wrong_codes: 0, paused_until: 0, wrong_passkeys: 0 };
export const countsOf = (file: SealedFile): Counts => ({ wrong_codes: file.wrong_codes, paused_until: file.paused_until, wrong_passkeys: file.version === 1 ? 0 : file.wrong_passkeys });

/** What stands outside the seal: always what the content says. */
export function openPart({ memory_kib, passes, lanes, salt }: Pick<SealedFile, keyof typeof hard>, { secret, passkeys, scripts, vault }: Content, { wrong_codes, paused_until, wrong_passkeys }: Counts): OpenPart {
  const app = secret === null ? 'off' : 'on';
  const ids = passkeys.map(({ id }) => id);
  if (vault !== null) return { version: 4, memory_kib, passes, lanes, salt, app, passkeys: ids, scripts, vault: vault.checksum, wrong_codes, paused_until, wrong_passkeys };
  if (scripts !== null) return { version: 3, memory_kib, passes, lanes, salt, app, passkeys: ids, scripts, wrong_codes, paused_until, wrong_passkeys };
  if (passkeys.length === 0) return { version: 1, memory_kib, passes, lanes, salt, second_factor: app, wrong_codes, paused_until };
  return { version: 2, memory_kib, passes, lanes, salt, app, passkeys: ids, wrong_codes, paused_until, wrong_passkeys };
}

/** Always the same bytes for the same values. */
function openBytes(open: OpenPart): Uint8Array {
  const { version, memory_kib, passes, lanes, salt, wrong_codes, paused_until } = open;
  const rest = open.version === 1 ? [open.second_factor, wrong_codes, paused_until] : [open.app, open.passkeys, wrong_codes, paused_until, open.wrong_passkeys, ...(open.version === 3 ? [open.scripts] : open.version === 4 ? [open.scripts, open.vault] : [])];
  return Buffer.from(JSON.stringify([version, memory_kib, passes, lanes, salt, ...rest]));
}

/** A new nonce every time, so the key can stay the same until the password changes. */
export function seal(open: OpenPart, { passkeys, scripts, vault, ...content }: Content, key: Uint8Array): SealedFile {
  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv(CIPHER, key, nonce, { authTagLength: TAG_BYTES }).setAAD(openBytes(open));
  const text = JSON.stringify({ ...content, ...(open.version === 1 ? {} : { passkeys }), ...(open.version >= 3 ? { scripts } : {}), ...(open.version === 4 ? { vault } : {}) });
  const bytes = Buffer.concat([cipher.update(text, 'utf8'), cipher.final(), cipher.getAuthTag()]);
  return { ...open, nonce: nonce.toString('base64'), sealed: bytes.toString('base64') };
}

/** Null: another password, or somebody changed the file and its checksum too. */
export function unseal(file: SealedFile, key: Uint8Array): Content | null {
  const [nonce, bytes] = [Buffer.from(file.nonce, 'base64'), Buffer.from(file.sealed, 'base64')];
  if (nonce.length !== NONCE_BYTES || bytes.length <= TAG_BYTES) return null;
  const decipher = createDecipheriv(CIPHER, key, nonce, { authTagLength: TAG_BYTES }).setAAD(openBytes(file)).setAuthTag(bytes.subarray(-TAG_BYTES));
  try {
    const text = Buffer.concat([decipher.update(bytes.subarray(0, -TAG_BYTES)), decipher.final()]).toString('utf8');
    const json = record().parse(parsed(text));
    const missing = { ...(file.version === 1 ? { passkeys: [] } : {}), ...(file.version >= 3 ? {} : { scripts: null }), ...(file.version === 4 ? {} : { vault: null }) };
    const content = contentSchema.parse(json.ok ? { ...json.value, ...missing } : null);
    return content.ok ? content.value : null;
  } catch {
    return null;
  }
}

function parsed(text: string): unknown {
  const json = parseJson(text, { maxLength: MAX_FILE_BYTES, maxDepth: 4 });
  return json.ok ? json.value : null;
}

/** Only for accidents: whoever changes the file on purpose can make this anew. */
const checksumOf = (file: SealedFile): string => createHash('sha256').update(openBytes(file)).update(`${file.nonce} ${file.sealed}`).digest('hex');

export const bytesOf = (file: SealedFile): Uint8Array => Buffer.from(`${JSON.stringify({ file, checksum: checksumOf(file) })}\n`);

/** Null when it is damaged. Told apart from a wrong password, or the operator would search for that for ever. */
export function fileOf(bytes: Uint8Array): SealedFile | null {
  const whole = wholeSchema.parse(parsed(Buffer.from(bytes).toString('utf8')));
  return whole.ok && whole.value.checksum === checksumOf(whole.value.file) ? whole.value.file : null;
}

/** A later TaskWarrant wrote it. That is not damage, and nobody should be told to delete it. */
export function isNewer(bytes: Uint8Array): boolean {
  const whole = record().parse(parsed(Buffer.from(bytes).toString('utf8')));
  const version = whole.ok ? versionOf(whole.value['file']) : undefined;
  return typeof version === 'number' && version > 4;
}

export interface State {
  readonly is: 'none' | 'damaged' | 'ready';
  readonly app: boolean;
  readonly passkeys: readonly string[];
  /** The checksum of the list of the trusted scripts. */
  readonly scripts: string | null;
  /** The checksum of the vault. */
  readonly vault: string | null;
}

/** What anybody can read who has the file. Only a sign-in proves it. */
export function stateOf(file: SealedFile | 'none' | 'damaged'): State {
  if (typeof file === 'string') return { is: file, app: false, passkeys: [], scripts: null, vault: null };
  if (file.version === 1) return { is: 'ready', app: file.second_factor === 'on', passkeys: [], scripts: null, vault: null };
  return { is: 'ready', app: file.app === 'on', passkeys: file.passkeys, scripts: file.version === 2 ? null : file.scripts, vault: file.version === 4 ? file.vault : null };
}
