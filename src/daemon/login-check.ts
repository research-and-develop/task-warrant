/** Tries a login the way a script does it. So if this works, scripts get in too. */
import type { ScriptRun } from '../core/scripts/ended.ts';
import { readScript, type Script } from '../core/scripts/script.ts';
import type { LoginResult } from '../core/servers/asked.ts';
import type { Login } from '../core/servers/login.ts';
import type { Order } from '../runner/index.ts';

export interface Tried {
  readonly result: LoginResult;
  /** The last words of `ssh`. */
  readonly said: string;
}

export type TryLogin = (target: string, login: Login, signal: AbortSignal) => Promise<Tried>;

/** It asks why, which scripts don't: then the greeting of the server would stand in their errors. */
const CHECK = `#!/usr/bin/env sh
# twarrant: login-check
# about: Whether a login works
# changes: nothing
# login: ssh

exec ssh -o LogLevel=INFO "$TWARRANT_TARGET" exit
`;
const MOST_SAID = 300;

/** What `ssh` says when it ends with 255, in the order in which it can happen. */
const WORDS: readonly (readonly [RegExp, LoginResult])[] = [
  [/no matching key exchange/i, 'old_exchange'],
  [/host key verification failed|host identification has changed|no matching host key/i, 'other_identity'],
  [/permission denied|too many authentication failures/i, 'refused'],
  [/could not resolve|timed out|refused|no route|unreachable|connection (?:closed|reset)|not known/i, 'unreachable'],
];

export const loginCheck = (runScript: (order: Order, signal: AbortSignal) => Promise<ScriptRun>): TryLogin => async (target, login, signal) =>
  resultOf(await runScript({ script: checkScript(), target, args: {}, secretOf: () => null, loginTo: () => login }, signal));

function checkScript(): Script {
  const read = readScript({ text: CHECK, files: [] });
  if (!read.ok) throw new Error('our own script is wrong');
  return read.script;
}

export function resultOf(run: ScriptRun): Tried {
  if (run.ended === 'not_started') return { result: 'failed', said: `this computer can't run scripts (${run.why}). "twarrant try" says more` };
  const lines = run.errors.split(/[\r\n]+/).filter((line) => line.trim() !== '');
  const said = (lines.at(-1) ?? '').slice(0, MOST_SAID);
  if (run.exitCode === 0) return { result: 'ready', said: '' };
  if (run.ended === 'timed_out') return { result: 'unreachable', said: 'no answer for a minute' };
  return { result: (run.exitCode === 255 ? WORDS.find(([pattern]) => pattern.test(run.errors))?.[1] : undefined) ?? 'failed', said };
}
