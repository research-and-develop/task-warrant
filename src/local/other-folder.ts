/** A folder of the operator, for the backup: in a cloud, on a stick, on another computer. Only commands use this, never the service: such a folder can hang. */
import { randomBytes } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';

export const codeIn = (error: unknown): string => (error instanceof Error && 'code' in error ? String(error.code) : 'unknown reason');

/** Makes its last part when that is missing. Throws when nobody can write there. */
export async function proveWritable(folder: string): Promise<void> {
  await fs.mkdir(folder).catch((error: unknown) => {
    if (codeIn(error) !== 'EEXIST') throw error;
  });
  const probe = path.join(folder, `taskwarrant-probe-${randomBytes(4).toString('hex')}.tmp`);
  await fs.writeFile(probe, '', { flag: 'wx' });
  await fs.unlink(probe);
}

/** What lies at the end of this path. Throws when nothing does. */
export async function kindAt(at: string): Promise<{ readonly isFolder: boolean; readonly size: number }> {
  const stats = await fs.stat(at);
  return { isFolder: stats.isDirectory(), size: stats.size };
}

export const namesAt = (folder: string): Promise<readonly string[]> => fs.readdir(folder);
export const bytesAt = async (file: string): Promise<Uint8Array> => fs.readFile(file);

/**
 * Puts a file there as a whole or not at all, and reads it back. Only then it removes the others that `toRemove` names.
 * `there`: the same one was there already. Never writes into a file that is there, which could be a link to another one.
 */
export async function putInto(folder: string, name: string, bytes: Uint8Array, toRemove: (names: readonly string[]) => readonly string[]): Promise<'there' | 'written' | 'different'> {
  const file = path.join(folder, name);
  const old = await fs.readFile(file).catch(() => null);
  if (old !== null && Buffer.from(bytes).equals(old)) return 'there';
  const half = `${file}.new`;
  await fs.unlink(half).catch(() => {});
  try {
    await fs.writeFile(half, bytes, { flag: 'wx', flush: true });
    await fs.rename(half, file);
  } catch (error) {
    await fs.unlink(half).catch(() => {});
    throw error;
  }
  if (!Buffer.from(bytes).equals(await fs.readFile(file))) return 'different';
  // One that can't be removed does no harm.
  for (const one of toRemove(await fs.readdir(folder))) await fs.unlink(path.join(folder, one)).catch(() => {});
  return 'written';
}
