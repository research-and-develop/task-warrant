/** `twarrant mcp` as a child process, with full control over both pipes. */
import assert from 'node:assert/strict';
import { type ChildProcess, spawn } from 'node:child_process';
import { tmpdir } from 'node:os';

import type { JsonObject } from '../../lib/matching.ts';
import type { Peer } from '../../lib/mcp-cases.ts';
import { type Command, commandUnderTest, emptyEnvironment } from './executable.ts';

/** From its start. Before it is asked for the last time a person may have to sign in several times, on a busy computer. */
const TOO_LONG_MS = 55_000;

export interface Ended {
  readonly code: number | null;
  readonly signal: string | null;
  readonly stderr: string;
}

export interface McpProcess extends Peer {
  readonly child: ChildProcess;
  readonly ended: Promise<Ended>;
  /** Everything it wrote to stdout so far. */
  stdout(): string;
}

interface Options {
  readonly command?: Command;
  /** Left out: a demo of its own. */
  readonly args?: readonly string[];
  readonly env?: NodeJS.ProcessEnv;
  /** False: nobody reads what it writes. */
  readonly read?: boolean;
}

export function startMcp({ command = commandUnderTest(), args: options = ['--environment', 'demo'], env = {}, read = true }: Options = {}): McpProcess {
  const [executable, ...args] = command;
  const child = spawn(executable, [...args, 'mcp', ...options], { cwd: tmpdir(), env: { ...emptyEnvironment(), ...env }, stdio: 'pipe' });
  const { stdin, stdout, stderr } = child;
  // It may be gone while we still write.
  stdin.on('error', () => {});

  let out = '';
  let errors = '';
  let taken = 0;
  let wake = () => {};
  if (read) {
    stdout.setEncoding('utf8').on('data', (text: string) => {
      out += text;
      wake();
    });
  }
  stderr.setEncoding('utf8').on('data', (text: string) => { errors += text; });

  const ended = new Promise<Ended>((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`still running after ${TOO_LONG_MS} ms`));
    }, TOO_LONG_MS);
    // Without a reader stdout never closes, so there the exit has to do.
    child.once(read ? 'close' : 'exit', (code: number | null, signal: string | null) => {
      clearTimeout(timer);
      stdout.destroy();
      resolve({ code, signal, stderr: errors });
      wake();
    });
  });
  ended.catch(() => {});

  /** Every complete line must be a message, or this throws. */
  const messages = (): JsonObject[] => out.split('\n').slice(0, -1).map((line) => JSON.parse(line) as JsonObject);

  return {
    child,
    ended,
    stdout: () => out,
    send: (line) => void stdin.write(`${line}\n`),
    async next() {
      while (messages().length <= taken) {
        assert.ok(child.exitCode === null && child.signalCode === null, `it ended: ${errors}`);
        await new Promise<void>((resolve) => { wake = resolve; });
      }
      return messages()[taken++] ?? assert.fail('no message');
    },
    async close() {
      stdin.end();
      assert.deepEqual(await ended, { code: 0, signal: null, stderr: '' });
      assert.ok(out === '' || out.endsWith('\n'), 'the last line is whole');
      return messages().slice(taken);
    },
  };
}
