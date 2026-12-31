/** Lets one run log in to its target. The key stays with us: what lies in the folder of the run only leads to it. */
import { execFile } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import type { Login } from '../core/servers/login.ts';
import { knownHost, openKeyService, settingsFor } from '../ssh/index.ts';
import type { Host } from './host.ts';
import type { Program } from './programs.ts';
import type { RunFolder } from './run-folder.ts';

export interface OpenLogin {
  /** For `ssh`. */
  readonly settings: string;
  /** Leads to the key. */
  readonly keys: string;
  close(): void;
}

const ASKING_MS = 5_000;

/** Null: it can't be made in this folder. */
export async function openLogin(folder: RunFolder, target: string, login: Login, { find, path: programs }: Pick<Program, 'find' | 'path'>, host: Host): Promise<OpenLogin | null> {
  const isWindows = host.platform === 'win32';
  const [keys, knownHosts] = [path.join(folder.login, 'keys'), path.join(folder.login, 'known_hosts')];
  const service = await openKeyService(login.key, keys, isWindows);
  if (service === null) return null;
  try {
    writeFileSync(knownHosts, knownHost(target, login), { flag: 'wx', mode: 0o600 });
    const settings = settingsFor(target, login, { keys, knownHosts }, await exchangesKnownTo(find(isWindows ? 'ssh.exe' : 'ssh'), programs, host));
    // The one of Git for Windows believes HOME.
    if (isWindows) {
      mkdirSync(path.join(folder.home, '.ssh'));
      writeFileSync(path.join(folder.home, '.ssh', 'config'), settings, { flag: 'wx' });
    }
    return { settings, keys, close: () => { service.close(); } };
  } catch {
    service.close();
    return null;
  }
}

/** None when there is no `ssh`. */
function exchangesKnownTo(ssh: string | null, programs: string, { env }: Host): Promise<readonly string[]> {
  if (ssh === null) return Promise.resolve([]);
  return new Promise((resolve) => {
    execFile(ssh, ['-Q', 'kex'], { timeout: ASKING_MS, windowsHide: true, env: { PATH: programs, ...(env['SystemRoot'] === undefined ? {} : { SystemRoot: env['SystemRoot'] }) } }, (error, stdout) => {
      resolve(error === null ? stdout.split(/\r?\n/) : []);
    });
  });
}
