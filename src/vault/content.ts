/** What the vault holds: how to get into each server, and its secrets. */
import { targetSchema } from '../core/policy/request.ts';
import { isSecretName } from '../core/scripts/header.ts';
import { ADDRESS, IDENTITY, MAX_PORT, MAX_SECRET, MAX_SECRETS, MAX_SERVERS, SECRET_VALUE, USER } from '../core/servers/server.ts';
import { dictionary, integer, list, literal, object, oneOf, orNull, type Schema, string, type TypeOf } from '../kit/schema/index.ts';

const flag: Schema<boolean> = { jsonSchema: { type: 'boolean' }, parse: (value, path) => (value === true ? literal(true) : literal(false)).parse(value, path) };

export const loginSchema = object({
  user: string({ maxLength: 32, pattern: USER.source, description: 'the name of a user' }),
  address: string({ maxLength: 253, pattern: ADDRESS.source, description: 'an address' }),
  port: integer({ min: 1, max: MAX_PORT }),
  identity: string({ maxLength: 8_100, pattern: IDENTITY.source, description: 'the key of a server' }),
  is_old: flag,
});
export const secretSchema = string({ maxLength: MAX_SECRET, pattern: SECRET_VALUE.source, description: 'one line' });

const server = object({
  name: targetSchema,
  /** `kind` says how the key is kept, so that a better one can follow. */
  login: orNull(object({ to: loginSchema, key: object({ kind: oneOf('ecdsa-p384'), private: string({ maxLength: 1_000, pattern: '^[A-Za-z0-9+/]+={0,2}$', description: 'base64' }) }) })),
  secrets: dictionary(secretSchema),
});
const whole = object({ version: literal(1), servers: list(server, { maxItems: MAX_SERVERS }) });

export type VaultServer = TypeOf<typeof server>;
export type VaultContent = readonly VaultServer[];

export const toJson = (servers: VaultContent): string => JSON.stringify({ version: 1, servers });

/** Null: it isn't what we write. */
export function contentOf(json: unknown): VaultContent | null {
  const parsed = whole.parse(json);
  if (!parsed.ok) return null;
  const { servers } = parsed.value;
  const isGood = new Set(servers.map(({ name }) => name)).size === servers.length && servers.every(({ secrets }) => Object.keys(secrets).length <= MAX_SECRETS && Object.keys(secrets).every(isSecretName));
  return isGood ? servers : null;
}
