/** What the vault holds: how to get into each server, its secrets with their ends, and where the backup goes. */
import { MAX_COPIES } from '../core/backup/copies.ts';
import { targetSchema } from '../core/policy/request.ts';
import { isSecretName } from '../core/scripts/header.ts';
import { type Ends, isEnds } from '../core/servers/ends.ts';
import { ADDRESS, IDENTITY, MAX_PORT, MAX_SECRET, MAX_SECRETS, MAX_SERVERS, SECRET_VALUE, USER } from '../core/servers/server.ts';
import { dictionary, integer, list, literal, object, oneOf, orNull, record, type Schema, string, type TypeOf } from '../kit/schema/index.ts';

const flag: Schema<boolean> = { jsonSchema: { type: 'boolean' }, parse: (value, path) => (value === true ? literal(true) : literal(false)).parse(value, path) };

/** A full path on this computer. Kept as it was given, and only the operator's command opens it. */
const FOLDER = /^[^\u0000-\u001f\u007f]+$/;
export const MAX_FOLDER = 1_000;

export const loginSchema = object({
  user: string({ maxLength: 32, pattern: USER.source, description: 'the name of a user' }),
  address: string({ maxLength: 253, pattern: ADDRESS.source, description: 'an address' }),
  port: integer({ min: 1, max: MAX_PORT }),
  identity: string({ maxLength: 8_100, pattern: IDENTITY.source, description: 'the key of a server' }),
  is_old: flag,
});
export const secretSchema = string({ maxLength: MAX_SECRET, pattern: SECRET_VALUE.source, description: 'one line' });

/** `kind` says how the key is kept, so that a better one can follow. */
const server = {
  name: targetSchema,
  login: orNull(object({ to: loginSchema, key: object({ kind: oneOf('ecdsa-p384'), private: string({ maxLength: 1_000, pattern: '^[A-Za-z0-9+/]+={0,2}$', description: 'base64' }) }) })),
};
const secret = object({ value: secretSchema, ends: orNull(string({ maxLength: 10, pattern: '^[0-9a-z-]+$', description: 'a day or "never"' })) });
const backup = object({
  /** The recovery key, in Base64. */
  key: string({ maxLength: 44, pattern: '^[A-Za-z0-9+/]{43}=$', description: 'base64' }),
  folder: string({ maxLength: MAX_FOLDER, pattern: FOLDER.source, description: 'a folder' }),
  id: string({ maxLength: 8, pattern: '^[0-9a-f]{8}$', description: 'an id' }),
  /** Of the last copy. */
  number: integer({ min: 0, max: MAX_COPIES }),
});
/** As long as nothing has an end and there is no backup, the first one is written. So whoever uses neither can go back. */
const first = object({ version: literal(1), servers: list(object({ ...server, secrets: dictionary(secretSchema) }), { maxItems: MAX_SERVERS }) });
const second = object({ version: literal(2), servers: list(object({ ...server, secrets: dictionary(secret) }), { maxItems: MAX_SERVERS }), backup: orNull(backup) });

export type VaultServer = TypeOf<typeof second>['servers'][number];
export type VaultContent = readonly VaultServer[];
export type BackupSetting = TypeOf<typeof backup>;
/** All of it. */
export interface VaultBook {
  readonly servers: VaultContent;
  readonly backup: BackupSetting | null;
}
export const EMPTY: VaultBook = { servers: [], backup: null };

const endsIn = (servers: VaultContent): readonly Ends[] => servers.flatMap(({ secrets }) => Object.values(secrets).map(({ ends }) => ends));

/** `version` 2: also when 1 would do. */
export function toJson({ servers, backup: to }: VaultBook, version: 1 | 2 = 1): string {
  if (version === 2 || to !== null || endsIn(servers).some((ends) => ends !== null)) return JSON.stringify({ version: 2, servers, backup: to });
  return JSON.stringify({ version: 1, servers: servers.map((one) => ({ ...one, secrets: Object.fromEntries(Object.entries(one.secrets).map(([name, { value }]) => [name, value])) })) });
}

/** Null: it isn't what we write. `newer`: a later TaskWarrant wrote it. */
export function bookOf(json: unknown): VaultBook | 'newer' | null {
  const read = record().parse(json);
  const version = read.ok ? read.value['version'] : undefined;
  if (typeof version === 'number' && version > 2) return 'newer';
  const book = version === 2 ? ofSecond(json) : ofFirst(json);
  return book !== null && isGood(book.servers) ? book : null;
}

function ofSecond(json: unknown): VaultBook | null {
  const parsed = second.parse(json);
  return parsed.ok ? { servers: parsed.value.servers, backup: parsed.value.backup } : null;
}

function ofFirst(json: unknown): VaultBook | null {
  const parsed = first.parse(json);
  if (!parsed.ok) return null;
  return { servers: parsed.value.servers.map((one) => ({ ...one, secrets: Object.fromEntries(Object.entries(one.secrets).map(([name, value]) => [name, { value, ends: null }])) })), backup: null };
}

function isGood(servers: VaultContent): boolean {
  return new Set(servers.map(({ name }) => name)).size === servers.length && servers.every(({ secrets }) => Object.keys(secrets).length <= MAX_SECRETS && Object.keys(secrets).every(isSecretName)) && endsIn(servers).every((ends) => ends === null || isEnds(ends));
}
