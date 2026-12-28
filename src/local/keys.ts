/** The keys that prove who connects: one file each. The files are the list, so removing one takes the access away. */
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { closeSync, fstatSync, openSync, readdirSync, readSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { type DataFolder, isPrivate } from './folder.ts';
import { codeOf, LocalProblem } from './problem.ts';

const KEY_BYTES = 32;
const NAME = /^[a-z0-9][a-z0-9-]{0,31}$/;
const CLIENT = 'client-';

/** Who somebody is on the pipe. An agent may be called "operator" and is still only `client-operator`. */
export const OPERATOR = 'operator';
export const identityOf = (client: string): string => `${CLIENT}${client}`;

/** The agent's name, or null for the operator and anything else. */
export const clientOf = (identity: string): string | null => {
  const name = identity.startsWith(CLIENT) ? identity.slice(CLIENT.length) : '';
  return isClientName(name) ? name : null;
};

export const isClientName = (name: string): boolean => NAME.test(name);

/** Checked here, because an identity comes from whoever connects and becomes the name of a file. */
function fileOf(folder: DataFolder, identity: string): string | null {
  return identity === OPERATOR || clientOf(identity) !== null ? path.join(folder.path, `${identity}.key`) : null;
}

/** False when there is one already: it is never replaced, because somebody may be using it. */
export function addKey(folder: DataFolder, identity: string): boolean {
  const file = fileOf(folder, identity);
  if (file === null) throw new RangeError('not an identity');
  try {
    writeFileSync(file, randomBytes(KEY_BYTES), { flag: 'wx', mode: 0o600 });
    return true;
  } catch (error) {
    if (codeOf(error) === 'EEXIST') return false;
    throw error;
  }
}

/** The key, or null when there is none that can be trusted. */
export function readKey(folder: DataFolder, identity: string): Uint8Array | null {
  const file = fileOf(folder, identity);
  if (file === null) return null;
  let descriptor: number | null = null;
  try {
    descriptor = openSync(file, 'r');
    const stats = fstatSync(descriptor);
    const key = new Uint8Array(KEY_BYTES);
    const whole = stats.isFile() && stats.size === KEY_BYTES && isPrivate(stats) && readSync(descriptor, key, 0, KEY_BYTES, 0) === KEY_BYTES;
    return whole ? key : null;
  } catch {
    return null;
  } finally {
    if (descriptor !== null) closeSync(descriptor);
  }
}

/** Whether this is still the key of that identity. */
export function isCurrentKey(folder: DataFolder, identity: string, key: Uint8Array): boolean {
  const current = readKey(folder, identity);
  return current !== null && timingSafeEqual(current, key);
}

/** False when there was none. */
export function removeKey(folder: DataFolder, identity: string): boolean {
  const file = fileOf(folder, identity);
  if (file === null) return false;
  try {
    rmSync(file);
    return true;
  } catch (error) {
    if (codeOf(error) === 'ENOENT') return false;
    throw error;
  }
}

/** Makes the operator's key if there is none. Without a good one a lock could never get in. */
export function ensureOperatorKey(folder: DataFolder): void {
  if (addKey(folder, OPERATOR) || readKey(folder, OPERATOR) !== null) return;
  throw new LocalProblem(`the key ${path.join(folder.path, `${OPERATOR}.key`)} is damaged or open to others: remove it and start again`);
}

/** The names of all agents that have a key, in order. */
export const listClients = (folder: DataFolder): readonly string[] =>
  readdirSync(folder.path)
    .flatMap((file) => (file.endsWith('.key') ? [clientOf(file.slice(0, -'.key'.length))] : []))
    .filter((name) => name !== null)
    .sort();
