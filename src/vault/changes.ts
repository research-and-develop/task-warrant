/** What can be changed in the vault. Each gives a new content, or a word that says why not, and never touches the old one. */
import { MAX_SECRET, MAX_SECRETS, MAX_SERVERS, MIN_SECRET, SECRET_VALUE, type ServerLogin } from '../core/servers/server.ts';
import { type Ends, isEnds } from '../core/servers/ends.ts';
import { isSecretName } from '../core/scripts/header.ts';
import { newKey } from '../ssh/index.ts';
import type { VaultContent, VaultServer } from './content.ts';

/** With a new key, if it has a login. */
export function withServer(content: VaultContent, name: string, to: ServerLogin | null): VaultContent | 'exists' | 'too_many' {
  if (content.some((server) => server.name === name)) return 'exists';
  if (content.length >= MAX_SERVERS) return 'too_many';
  return inOrder([...content, { name, login: to === null ? null : { to, key: { kind: 'ecdsa-p384', private: newKey() } }, secrets: {} }]);
}

/** Its key and its secrets stay. One that had no login gets a key now. */
export const withLogin = (content: VaultContent, name: string, to: ServerLogin): VaultContent | 'unknown' =>
  each(content, [name], (server) => ({ ...server, login: { to, key: server.login?.key ?? { kind: 'ecdsa-p384', private: newKey() } } }));

export const withoutServer = (content: VaultContent, name: string): VaultContent | 'unknown' =>
  content.some((server) => server.name === name) ? content.filter((server) => server.name !== name) : 'unknown';

export function withSecret(content: VaultContent, names: readonly string[], secret: string, value: string, ends: Ends): VaultContent | 'unknown' | 'too_many' | 'bad_secret' {
  if (!isSecretName(secret) || value.length < MIN_SECRET || value.length > MAX_SECRET || !SECRET_VALUE.test(value) || !value.isWellFormed() || (ends !== null && !isEnds(ends))) return 'bad_secret';
  const changed = each(content, names, (server) => ({ ...server, secrets: { ...server.secrets, [secret]: { value, ends } } }));
  return typeof changed !== 'string' && changed.some(({ secrets }) => Object.keys(secrets).length > MAX_SECRETS) ? 'too_many' : changed;
}

const lacks = (content: VaultContent, names: readonly string[], secret: string): boolean => content.some(({ name, secrets }) => names.includes(name) && !Object.hasOwn(secrets, secret));

/** Another end for the same value. `unknown` also when one of them has no such secret. */
export function withEnds(content: VaultContent, names: readonly string[], secret: string, ends: string): VaultContent | 'unknown' | 'bad_secret' {
  if (!isEnds(ends)) return 'bad_secret';
  if (lacks(content, names, secret)) return 'unknown';
  return each(content, names, (server) => ({ ...server, secrets: Object.fromEntries(Object.entries(server.secrets).map(([name, one]) => [name, name === secret ? { ...one, ends } : one])) }));
}

/** `unknown` also when one of them has no such secret. */
export function withoutSecret(content: VaultContent, names: readonly string[], secret: string): VaultContent | 'unknown' {
  if (lacks(content, names, secret)) return 'unknown';
  return each(content, names, (server) => ({ ...server, secrets: Object.fromEntries(Object.entries(server.secrets).filter(([name]) => name !== secret)) }));
}

/** All of them, or none. */
function each(content: VaultContent, names: readonly string[], change: (server: VaultServer) => VaultServer): VaultContent | 'unknown' {
  const isKnown = names.length > 0 && names.every((name) => content.some((server) => server.name === name));
  return isKnown ? content.map((server) => (names.includes(server.name) ? change(server) : server)) : 'unknown';
}

const inOrder = (servers: readonly VaultServer[]): VaultContent => [...servers].sort((a, b) => (a.name < b.name ? -1 : 1));
