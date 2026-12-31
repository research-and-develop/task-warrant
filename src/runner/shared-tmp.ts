/**
 * All programs of Git for Windows that run at the same time share one `/tmp`, those of the operator too, and the first
 * of them decides which folder that is (tried on 2026-12-31). If that were a script, `/tmp` would be the folder of its run, and
 * gone for all others when it ends. So before each script one of ours starts, in the temporary folder of the operator, and stays
 * as long as the script does.
 */
import { spawn } from 'node:child_process';
import { statSync } from 'node:fs';

import type { Host } from './host.ts';

/** It repeats what it hears, which shows that it is there, and ends when nobody is left who could talk to it. */
const PROGRAM = 'cat.exe';
/** Without it the script runs all the same, only `/tmp` may go away. */
const STARTING_MS = 5_000;

/** `instead`: a folder that stays, for when the operator has none. Returns what gives it up. */
export function holdTmp(find: (name: string) => string | null, instead: string, { platform, env }: Host): Promise<() => void> {
  const program = platform === 'win32' ? find(PROGRAM) : null;
  const nothing = (): void => {};
  if (program === null) return Promise.resolve(nothing);
  const temp = [env['TEMP'], env['TMP']].find(isFolder) ?? instead;
  return new Promise((resolve) => {
    const child = spawn(program, [], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true, env: { TEMP: temp, TMP: temp, ...(env['SystemRoot'] === undefined ? {} : { SystemRoot: env['SystemRoot'] }) } });
    const { stdin, stdout } = child;
    const late = setTimeout(() => {
      child.kill();
    }, STARTING_MS);
    const settle = (letGo: () => void) => (): void => {
      clearTimeout(late);
      resolve(letGo);
    };
    child.on('error', settle(nothing)).on('exit', settle(nothing));
    stdin.on('error', nothing);
    stdout.once('data', settle(() => {
      stdin.end();
    }));
    stdin.write('\n');
  });
}

function isFolder(place: string | undefined): place is string {
  try {
    return place !== undefined && statSync(place).isDirectory();
  } catch {
    return false;
  }
}
