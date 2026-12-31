/** The one folder a service has: keys, its lock and, on Linux, its socket. Two folders are two services. */
import { mkdirSync, realpathSync, type Stats, statSync } from 'node:fs';
import { homedir, hostname, platform, release, userInfo } from 'node:os';
import path from 'node:path';

import { codeOf, LocalProblem } from './problem.ts';

export interface DataFolder {
  /** Without links, so that every way to write it gives the same service. */
  readonly path: string;
}

export const ON_WINDOWS = platform() === 'win32';

/** Linux inside Windows, which shares the browser and the name `localhost` with it, but not the ports. */
export const IN_WSL = platform() === 'linux' && /microsoft/i.test(release());

export const isFullPath = (given: string): boolean => path.isAbsolute(given);

/** Home comes from the system: `HOME` and `USERPROFILE` differ between an agent, a test and a terminal. */
const wantedFolder = (given: string | undefined): string => {
  const wanted = given ?? path.join(userInfo().homedir, '.taskwarrant');
  if (!isFullPath(wanted)) throw new LocalProblem('the folder must be a full path');
  return wanted;
};

/** Makes the folder if it is missing. */
export function createFolder(given?: string): DataFolder {
  const wanted = wantedFolder(given);
  try {
    mkdirSync(wanted, { recursive: true, mode: 0o700 });
  } catch (error) {
    throw new LocalProblem(`the folder ${wanted} can't be made (${codeOf(error) ?? 'unknown reason'})`);
  }
  return checked(wanted) ?? missing(wanted);
}

/** The folder, or null when there is none, and so no service and no key. */
export const findFolder = (given?: string): DataFolder | null => checked(wantedFolder(given));

/** Holds one folder for each script that runs. */
export const runsIn = (folder: DataFolder): string => path.join(folder.path, 'runs');

/** Which servers the person's own `ssh` knows. Unlike ours, that program believes the environment. */
export const ownKnownHosts = (): string => path.join(homedir(), '.ssh', 'known_hosts');

function checked(wanted: string): DataFolder | null {
  try {
    const stats = statSync(wanted);
    if (!stats.isDirectory()) throw new LocalProblem(`${wanted} is not a folder`);
    if (!isPrivate(stats)) throw new LocalProblem(`the folder ${wanted} must belong to you alone: chmod 700 it`);
    return { path: realpathSync.native(wanted) };
  } catch (error) {
    if (error instanceof LocalProblem) throw error;
    if (codeOf(error) === 'ENOENT') return null;
    throw new LocalProblem(`the folder ${wanted} can't be used (${codeOf(error) ?? 'unknown reason'})`);
  }
}

function missing(wanted: string): never {
  throw new LocalProblem(`the folder ${wanted} is gone again`);
}

/** Ours, and closed to everybody else. Windows has no such bits: there the user's own folder is closed already. */
export const isPrivate = ({ mode, uid }: Pick<Stats, 'mode' | 'uid'>): boolean => ON_WINDOWS || ((mode & 0o077) === 0 && uid === userInfo().uid);

/** So that an authenticator app can tell two computers apart. */
export const computerName = (): string => hostname().toLowerCase().replaceAll(/[^a-z0-9-]/g, '').slice(0, 19) || 'computer';
