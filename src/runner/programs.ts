/** Finds what runs a script, by its full path, among the programs that whoever started us can use. */
import { accessSync, constants, statSync } from 'node:fs';
import path from 'node:path';

import type { Language } from '../core/scripts/header.ts';
import type { Host } from './host.ts';

export interface Program {
  readonly program: string;
  /** For the script. */
  readonly path: string;
  /** Another one, by its full path. */
  find(name: string): string | null;
}

/** Null: it isn't installed. */
export function programFor(language: Language, host: Host): Program | null {
  const isWindows = host.platform === 'win32';
  const folders = foldersIn(host.env['PATH'], isWindows);
  const git = isWindows ? gitFolder(folders, host) : null;
  // First, so that "sort" and "find" are those of Bash and not those of Windows.
  const all = git === null ? folders : [path.join(git, 'usr', 'bin'), path.join(git, 'mingw64', 'bin'), ...folders];
  const program = isWindows ? onWindows(language, all, git, host) : language === 'node' ? host.execPath : firstIn(all, [language]);
  return program === null ? null : { program, path: all.join(isWindows ? ';' : ':'), find: (name) => firstIn(all, [name]) };
}

function onWindows(language: Language, folders: readonly string[], git: string | null, host: Host): string | null {
  switch (language) {
    case 'node':
      return host.execPath;
    case 'python3':
      // The Store puts programs there that only open the Store.
      return firstIn(folders.filter((folder) => !/[\\/]WindowsApps[\\/]?$/i.test(folder)), ['python3.exe', 'python.exe']);
    default:
      // Never any other: the "bash" of Windows itself is that of WSL, which gets no environment.
      return git === null ? null : path.join(git, 'usr', 'bin', `${language}.exe`);
  }
}

/** Without those that depend on the folder somebody is in: a program lying there would be taken. */
const foldersIn = (value: string | undefined, isWindows: boolean): readonly string[] =>
  (value ?? '').split(isWindows ? ';' : ':').filter((folder) => (isWindows ? /^(?:[A-Za-z]:[\\/]|\\\\)/.test(folder) : folder.startsWith('/')));

/** Git for Windows, wherever it was installed. */
function gitFolder(folders: readonly string[], { env }: Host): string | null {
  const near = folders.flatMap((folder) => [path.join(folder, '..'), path.join(folder, '..', '..')]);
  const usual = [env['ProgramFiles'], env['LOCALAPPDATA']].flatMap((folder) => (folder === undefined ? [] : [path.join(folder, 'Git'), path.join(folder, 'Programs', 'Git')]));
  return [...near, ...usual].find((folder) => isProgram(path.join(folder, 'usr', 'bin', 'bash.exe')) && isProgram(path.join(folder, 'usr', 'bin', 'sh.exe'))) ?? null;
}

const firstIn = (folders: readonly string[], names: readonly string[]): string | null =>
  names.flatMap((name) => folders.map((folder) => path.join(folder, name))).find(isProgram) ?? null;

function isProgram(place: string): boolean {
  try {
    accessSync(place, constants.X_OK);
    return statSync(place).isFile();
  } catch {
    return false;
  }
}
