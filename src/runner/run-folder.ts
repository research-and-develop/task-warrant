/** The folder of one run. Nothing in it is needed later. */
import { randomBytes } from 'node:crypto';
import { chmodSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import path from 'node:path';

import type { Language } from '../core/scripts/header.ts';
import type { Script } from '../core/scripts/script.ts';
import type { Host } from './host.ts';

export interface RunFolder {
  /** Holds the script with its files, and it is run there. */
  readonly script: string;
  readonly file: string;
  readonly home: string;
  readonly temp: string;
  readonly control: string;
  /** What `ssh` needs to log in. */
  readonly login: string;
  /** For programs that stand before those of the system. */
  readonly programs: string;
  /** False: something of it is left. */
  remove(): Promise<boolean>;
}

const ENDING: Readonly<Record<Language, string>> = { bash: 'sh', sh: 'sh', python3: 'py', node: 'js' };

/** Windows starts nothing in a folder with a longer path than 259, and the script has files of its own below. */
const LONGEST_ON_WINDOWS = 200;

/** Linux cuts PATH at each ":", so our programs would not be found there, and those of the operator would. */
const isUsable = (folder: string, { platform }: Host): boolean => (platform === 'win32' ? folder.length <= LONGEST_ON_WINDOWS : !folder.includes(':'));

/** `base` holds one folder for each run. Null: it can't be written, or nothing can run there. */
export function createRunFolder(base: string, { header, text, files }: Script, host: Host): RunFolder | null {
  const own = path.join(base, `${host.pid}-${randomBytes(8).toString('hex')}`);
  if (!isUsable(own, host)) return null;
  const [script, home, temp, control, login] = [path.join(own, 'script'), path.join(own, 'home'), path.join(own, 'temp'), path.join(own, 'control'), path.join(own, 'login')];
  // Whatever its files are called, it keeps a name of its own.
  const taken = files.map((file) => file.path.toLowerCase().split('/')[0] ?? '');
  const names = Array.from({ length: files.length + 1 }, (_, at) => `${header.name}${'_'.repeat(at)}.${ENDING[header.language]}`);
  const file = path.join(script, names.find((name) => !taken.includes(name)) ?? names[0] ?? 'script');
  try {
    for (const folder of [script, home, temp, control, login]) mkdirSync(folder, { recursive: true, mode: 0o700 });
    writeFileSync(file, text, { flag: 'wx', mode: 0o600 });
    for (const one of files) {
      const place = path.join(script, ...one.path.split('/'));
      mkdirSync(path.dirname(place), { recursive: true, mode: 0o700 });
      writeFileSync(place, one.text, { flag: 'wx', mode: 0o600 });
    }
    // Node takes its settings from the next folder above that has some.
    if (!taken.includes('package.json')) writeFileSync(path.join(script, 'package.json'), '{}', { flag: 'wx', mode: 0o600 });
  } catch {
    rmSync(own, { recursive: true, force: true });
    return null;
  }
  return { script, file, home, temp, control, login, programs: path.join(own, 'programs'), remove: () => removed(own) };
}

/** What a run left behind whose service was killed. Those of a service that runs stay. */
export async function removeOld(base: string, host: Host): Promise<void> {
  let names: readonly string[] = [];
  try {
    names = readdirSync(base);
  } catch {
    // There are none yet.
  }
  for (const name of names) {
    const pid = Number(/^(\d{1,10})-[0-9a-f]{16}$/.exec(name)?.[1] ?? Number.NaN);
    if (pid > 0 && pid !== host.pid && !isAlive(pid, host)) await removed(path.join(base, name));
  }
}

function isAlive(pid: number, host: Host): boolean {
  try {
    return host.kill(pid, 0);
  } catch (error) {
    // It lives, and belongs to somebody else.
    return error instanceof Error && 'code' in error && error.code === 'EPERM';
  }
}

/** Windows may still hold a file for a moment. What stays is removed by a later run. */
async function removed(folder: string): Promise<boolean> {
  const remove = (): Promise<boolean> => rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).then(() => true, () => false);
  if (await remove()) return true;
  // On Linux nobody can empty a folder that is closed to writing.
  open(folder);
  return remove();
}

/** Follows no link. */
function open(folder: string): void {
  try {
    chmodSync(folder, 0o700);
    for (const entry of readdirSync(folder, { withFileTypes: true })) if (entry.isDirectory()) open(path.join(folder, entry.name));
  } catch {
    // Then removing it says so.
  }
}
