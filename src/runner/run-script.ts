/** Runs one trusted script: folder, environment, limits, and nothing of a secret in what comes back. */
import { environmentOf } from '../core/scripts/environment.ts';
import type { ArgumentValues } from '../core/scripts/arguments.ts';
import { shortened } from '../core/scripts/output.ts';
import type { ScriptRun } from '../core/scripts/ended.ts';
import type { Script } from '../core/scripts/script.ts';
import type { Login } from '../core/servers/login.ts';
import { hide, type Secret } from '../kit/hide/index.ts';
import type { Host, Start } from './host.ts';
import { openLogin, type OpenLogin } from './login.ts';
import { settingsOfHome, writeOwnSsh } from './own-ssh.ts';
import { type Program, programFor } from './programs.ts';
import { createRunFolder, removeOld, type RunFolder } from './run-folder.ts';
import { type Ran, run } from './running.ts';
import { holdTmp } from './shared-tmp.ts';

/** Port: the value of a secret for one target. Null: there is none. */
export type SecretSource = (target: string, name: string) => string | null;

/** Port: the way into a target. Null: there is none. */
export type LoginSource = (target: string) => Login | null;

export interface Order {
  /** The copy that was checked. */
  readonly script: Script;
  readonly target: string;
  /** Checked with `argumentsOf`. */
  readonly args: ArgumentValues;
  readonly secretOf: SecretSource;
  readonly loginTo: LoginSource;
}

export interface RunnerParts {
  /** Holds one folder for each run. */
  readonly base: string;
  readonly host: Host;
  readonly limits: RunLimits;
}

export interface RunLimits {
  /** What `# minutes: 1` means. */
  readonly minuteMs: number;
  readonly maxBytes: number;
  readonly maxOutput: number;
  readonly maxErrors: number;
}

export const RUN_LIMITS: RunLimits = { minuteMs: 60_000, maxBytes: 1024 * 1024, maxOutput: 24 * 1024, maxErrors: 8 * 1024 };

/** Settles once nothing of it runs any more, or nothing more can be done about it. */
export async function runScript({ script, target, args, secretOf, loginTo }: Order, { base, host, limits }: RunnerParts, signal: AbortSignal): Promise<ScriptRun> {
  const { header } = script;
  const secrets = header.secrets.flatMap((name): Secret[] => {
    const value = secretOf(target, name);
    return value === null ? [] : [{ name, value }];
  });
  if (secrets.length !== header.secrets.length) return { ended: 'not_started', why: 'no_secret' };
  const login = header.login === null ? null : loginTo(target);
  if (header.login !== null && login === null) return { ended: 'not_started', why: 'no_login' };
  const found = programFor(header.language, host);
  if (found === null) return { ended: 'not_started', why: 'no_program' };
  await removeOld(base, host);
  const folder = createRunFolder(base, script, host);
  if (folder === null) return { ended: 'not_started', why: 'no_folder' };
  const late = AbortSignal.timeout(header.minutes * limits.minuteMs);
  let ran: Ran | null = null;
  let isRemoved = false;
  let open: OpenLogin | null = null;
  const letGo = await holdTmp(found.find, base, host);
  try {
    open = login === null ? null : await openLogin(folder, target, login, found, host);
    if (login !== null && open === null) return { ended: 'not_started', why: 'no_folder' };
    const start = startOf(folder, found, { target, args, secrets, open }, host);
    ran = await run(start, host, AbortSignal.any([signal, late]), limits.maxBytes);
  } finally {
    open?.close();
    letGo();
    isRemoved = await folder.remove();
  }
  if (ran === null) return { ended: 'not_started', why: 'no_stop' };
  const textOf = (bytes: Uint8Array, most: number): string => shortened(hide(new TextDecoder().decode(bytes), secrets), most);
  return {
    ended: ran.ended === 'stopped' && !signal.aborted ? 'timed_out' : ran.ended,
    exitCode: ran.exitCode,
    output: textOf(ran.output, limits.maxOutput),
    errors: textOf(ran.errors, limits.maxErrors),
    isAllGone: ran.isAllGone,
    isRemoved,
  };
}

function startOf(folder: RunFolder, { program, path, find }: Program, { target, args, secrets, open }: { readonly target: string; readonly args: ArgumentValues; readonly secrets: readonly Secret[]; readonly open: OpenLogin | null }, host: Host): Start {
  const isWindows = host.platform === 'win32';
  // The one of Git for Windows believes HOME.
  if (!isWindows) writeOwnSsh(folder.programs, open?.settings ?? settingsOfHome(folder.home), find);
  const env = environmentOf({
    target,
    args,
    secrets: Object.fromEntries(secrets.map(({ name, value }) => [name, value])),
    path: isWindows ? path : `${folder.programs}:${path}`,
    home: folder.home,
    temp: folder.temp,
    systemRoot: isWindows ? (host.env['SystemRoot'] ?? 'C:\\Windows') : null,
  });
  return { program, file: folder.file, folder: folder.script, env, control: folder.control, marked: isWindows ? (open?.keys ?? null) : null };
}
