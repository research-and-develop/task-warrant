/** Real scripts in real processes, each in a folder of its own. */
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';

import type { ArgumentValues } from '../../../src/core/scripts/arguments.ts';
import type { Language } from '../../../src/core/scripts/header.ts';
import { readScript, type Script, type ScriptFile } from '../../../src/core/scripts/script.ts';
import type { Login } from '../../../src/core/servers/login.ts';
import { type Host, RUN_LIMITS, type RunLimits, runScript, type SecretSource } from '../../../src/runner/index.ts';
import { scriptText } from '../core/scripts/support.ts';
import { temporaryFolder, until } from '../local/support.ts';

export const ON_WINDOWS = process.platform === 'win32';

export function scriptOf(body: string, { language = 'bash' as Language, more = [] as readonly string[], files = [] as readonly ScriptFile[] } = {}): Script {
  const read = readScript({ text: scriptText({ language, more, body }), files });
  if (!read.ok) throw new Error(JSON.stringify(read.problems));
  return read.script;
}

export interface Options {
  readonly args?: ArgumentValues;
  readonly secretOf?: SecretSource;
  readonly login?: Login | null;
  readonly limits?: Partial<RunLimits>;
  readonly signal?: AbortSignal;
  readonly host?: Partial<Host>;
}

/** The process itself, with something replaced. */
export const hostWith = (other: Partial<Host> = {}): Host => ({
  platform: process.platform, pid: process.pid, execPath: process.execPath, env: process.env, kill: (pid, signal) => process.kill(pid, signal), ...other,
});

export function place(name = 'of the runs') {
  const outer = path.join(temporaryFolder().path, name);
  mkdirSync(outer);
  const base = path.join(outer, 'runs');
  const run = (script: Script, { args = {}, secretOf = () => null, login = null, limits = {}, signal = new AbortController().signal, host = {} }: Options = {}) =>
    runScript({ script, target: 'web-01', args, secretOf, loginTo: () => login }, { base, host: hostWith(host), limits: { ...RUN_LIMITS, ...limits } }, signal);
  return { outer, base, run, left: () => (existsSync(base) ? readdirSync(base) : []) };
}

/** For Bash, which takes "/" on Windows too. */
export const forBash = (file: string): string => file.replaceAll('\\', '/');

/** Something in the background that writes the time into a file as long as it lives, and holds no output. */
export const beating = (file: string, before = ''): string => `${before} bash -c 'while :; do date +%s%N > "${forBash(file)}"; sleep 0.05; done' > /dev/null 2>&1 &`;

const contentOf = (file: string): string => (existsSync(file) ? readFileSync(file, 'utf8') : '');

export const beats = (file: string): Promise<void> => until(() => contentOf(file) !== '');

/** Whether it still writes. Longer than several beats, also on a busy computer. */
export async function isBeating(file: string, looks = 12): Promise<boolean> {
  const before = contentOf(file);
  for (let look = 0; look < looks; look++) {
    await wait(50);
    if (contentOf(file) !== before) return true;
  }
  return false;
}

/** After the end of the service nobody waits for the rest, so it may take a moment. */
export async function endsSoon(file: string): Promise<boolean> {
  for (let look = 0; look < 10; look++) if (!(await isBeating(file))) return true;
  return false;
}
