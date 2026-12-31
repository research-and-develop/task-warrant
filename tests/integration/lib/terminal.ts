/** A real terminal with a command in it, and somebody who types. */
import assert from 'node:assert/strict';
import { type ChildProcess, execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { type Command, emptyEnvironment } from './executable.ts';

export interface Typing {
  readonly child: ChildProcess;
  readonly ended: Promise<{ readonly exitCode: number; readonly output: string }>;
  /** Waits until this is shown, after everything that was waited for before. Gives what was shown up to its end. */
  shows(text: string): Promise<string>;
  type(text: string): void;
}

const WINDOWS = process.platform === 'win32';
const PATIENCE_MS = 20_000;

/** The programs of Git for Windows, which are those of Linux. */
const gitPrograms = (): string => path.resolve(execFileSync('git', ['--exec-path'], { encoding: 'utf8' }).trim(), '..', '..', '..', 'usr', 'bin');

/** Git for Windows brings one. On Linux `script` is part of the system. */
function terminalCommand(command: Command): Command {
  if (!WINDOWS) return ['script', '-qec', command.map((part) => `'${part.replaceAll("'", `'\\''`)}'`).join(' '), '/dev/null'];
  const winpty = path.join(gitPrograms(), 'winpty.exe');
  assert.ok(existsSync(winpty), `these tests need ${winpty}, which Git for Windows installs`);
  return [winpty, '-Xallow-non-tty', '-Xplain', ...command];
}

/** What a person would see: without colours and movements, and without the breaks that only the width of the window makes. */
const seen = (raw: string): string => raw.replaceAll(/\u{1b}\[[0-?]*[ -/]*[@-~]/gu, '').replaceAll('\r', '');

export function inTerminal([executable, ...first]: Command, args: readonly string[]): Typing {
  const folder = mkdtempSync(path.join(tmpdir(), 'tw-code-'));
  const codeFile = path.join(folder, 'code');
  const [program, ...rest] = terminalCommand([process.execPath, path.join(import.meta.dirname, 'exit-code.ts'), codeFile, executable, ...first, ...args]);
  // No test opens the browser of whoever runs it.
  const child = spawn(program, rest, { cwd: tmpdir(), env: { ...emptyEnvironment(), BROWSER: 'none', PATH: WINDOWS ? gitPrograms() : '/usr/bin:/bin' }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  let [raw, from] = ['', 0];
  const waiting = new Set<() => void>();
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding('utf8').on('data', (text: string) => {
      raw += text;
      for (const look of [...waiting]) look();
    });
  }
  const ended = new Promise<Awaited<Typing['ended']>>((resolve) => {
    child.once('close', () => {
      const code = existsSync(codeFile) ? readFileSync(codeFile, 'utf8') : 'NaN';
      rmSync(folder, { recursive: true, force: true });
      resolve({ exitCode: Number(code), output: seen(raw) });
      for (const look of [...waiting]) look();
    });
  });
  return {
    child,
    ended,
    shows: (wanted) =>
      new Promise((resolve, reject) => {
        // winpty sends the space at the end of a question only together with what follows.
        const text = wanted.trimEnd();
        const stop = () => {
          clearTimeout(timer);
          waiting.delete(look);
        };
        const fail = () => {
          stop();
          reject(new Error(`the terminal never showed "${text}". It showed:\n${seen(raw).slice(from)}`));
        };
        const timer = setTimeout(fail, PATIENCE_MS);
        const look = () => {
          const at = seen(raw).indexOf(text, from);
          if (at !== -1) {
            stop();
            const shown = seen(raw).slice(from, at + text.length);
            from = at + text.length;
            resolve(shown);
          } else if (child.exitCode !== null) fail();
        };
        waiting.add(look);
        look();
      }),
    type: (text) => void child.stdin.write(text),
  };
}
