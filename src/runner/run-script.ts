/** Runs one trusted script: folder, environment, limits, and nothing of a secret in what comes back. */
import { environmentOf } from '../core/scripts/environment.ts';
import type { ArgumentValues } from '../core/scripts/arguments.ts';
import { shortened } from '../core/scripts/output.ts';
import type { Script } from '../core/scripts/script.ts';
import { hide, type Secret } from '../kit/hide/index.ts';
import type { Host, Start } from './host.ts';
import { writeOwnSsh } from './own-ssh.ts';
import { type Program, programFor } from './programs.ts';
import { createRunFolder, removeOld, type RunFolder } from './run-folder.ts';
import { type Ran, run } from './running.ts';

/** Port: the value of a secret for one target. Null: there is none. */
export type SecretSource = (target: string, name: string) => string | null;

export interface Order {
  /** The copy that was checked. */
  readonly script: Script;
  readonly target: string;
  /** Checked with `argumentsOf`. */
  readonly args: ArgumentValues;
}

export interface RunnerParts {
  /** Holds one folder for each run. */
  readonly base: string;
  readonly host: Host;
  readonly secretOf: SecretSource;
  readonly limits: RunLimits;
}

export interface RunLimits {
  /** What `# minutes: 1` means. */
  readonly minuteMs: number;
  readonly maxBytes: number;
  readonly maxOutput: number;
  readonly maxErrors: number;
}

export const RUN_LIMITS: RunLimits = { minuteMs: 60_000, maxBytes: 1024 * 1024, maxOutput: 48 * 1024, maxErrors: 16 * 1024 };

export type NotStarted = 'no_secret' | 'no_program' | 'no_folder' | 'no_stop';

export type ScriptRun =
  | { readonly ended: 'not_started'; readonly why: NotStarted }
  | {
      readonly ended: Ran['ended'] | 'timed_out';
      readonly exitCode: number | null;
      readonly output: string;
      readonly errors: string;
      /** False: something that it started may still run. */
      readonly isAllGone: boolean;
      /** False: what it wrote may still lie in its folder. */
      readonly isRemoved: boolean;
    };

/** Settles once nothing of it runs any more, or nothing more can be done about it. */
export async function runScript({ script, target, args }: Order, { base, host, secretOf, limits }: RunnerParts, signal: AbortSignal): Promise<ScriptRun> {
  const { header } = script;
  const secrets = header.secrets.flatMap((name): Secret[] => {
    const value = secretOf(target, name);
    return value === null ? [] : [{ name, value }];
  });
  if (secrets.length !== header.secrets.length) return { ended: 'not_started', why: 'no_secret' };
  const found = programFor(header.language, host);
  if (found === null) return { ended: 'not_started', why: 'no_program' };
  await removeOld(base, host);
  const folder = createRunFolder(base, script, host);
  if (folder === null) return { ended: 'not_started', why: 'no_folder' };
  const late = AbortSignal.timeout(header.minutes * limits.minuteMs);
  let ran: Ran | null = null;
  let isRemoved = false;
  try {
    const start = startOf(folder, found, { target, args, secrets }, host);
    ran = await run(start, host, AbortSignal.any([signal, late]), limits.maxBytes);
  } finally {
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

function startOf(folder: RunFolder, { program, path, find }: Program, { target, args, secrets }: { readonly target: string; readonly args: ArgumentValues; readonly secrets: readonly Secret[] }, host: Host): Start {
  const isWindows = host.platform === 'win32';
  // The one of Git for Windows believes HOME.
  if (!isWindows) writeOwnSsh(folder.programs, folder.home, find);
  const env = environmentOf({
    target,
    args,
    secrets: Object.fromEntries(secrets.map(({ name, value }) => [name, value])),
    path: isWindows ? path : `${folder.programs}:${path}`,
    home: folder.home,
    temp: folder.temp,
    systemRoot: isWindows ? (host.env['SystemRoot'] ?? 'C:\\Windows') : null,
  });
  return { program, file: folder.file, folder: folder.script, env, control: folder.control };
}
