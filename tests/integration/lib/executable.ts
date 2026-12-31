/**
 * Runs the executable under test from the outside. By default that is the
 * compiled CLI. To check another implementation against the same contracts:
 *
 *   TWARRANT_TEST_COMMAND='["/path/to/twarrant"]' TWARRANTD_TEST_COMMAND='["/path/to/twarrantd"]' node scripts/test.ts contract
 *
 * Each value is a JSON list: a trusted executable, then its first arguments.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

export const ROOT = path.resolve(import.meta.dirname, '..', '..', '..');
export const COMPILED_CLI = path.join(ROOT, 'dist', 'cli', 'index.js');
const COMPILED = { TWARRANT_TEST_COMMAND: COMPILED_CLI, TWARRANTD_TEST_COMMAND: path.join(ROOT, 'dist', 'daemon', 'index.js') } as const;

export type Command = readonly [string, ...string[]];

export interface Outcome {
  readonly exitCode: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

const fromSetting = (name: keyof typeof COMPILED): Command => {
  const configured = process.env[name];
  if (configured === undefined) {
    assert.ok(existsSync(COMPILED[name]), 'dist/ is missing: run "npm run build" first');
    return [process.execPath, COMPILED[name]];
  }
  const command: unknown = JSON.parse(configured);
  assert.ok(Array.isArray(command) && command.every((part) => typeof part === 'string'), `${name} must be a JSON list of strings`);
  const [executable, ...args] = command;
  assert.ok(executable !== undefined, `${name} is empty`);
  return [executable, ...args];
};

export const commandUnderTest = (): Command => fromSetting('TWARRANT_TEST_COMMAND');
export const serviceUnderTest = (): Command => fromSetting('TWARRANTD_TEST_COMMAND');

/** Almost empty, so nothing local can help. Windows adds PATH by itself, and on Linux it is that of a plain system. */
/** Not there, so nothing of whoever runs the tests is read, such as the servers that their `ssh` knows. */
const NO_HOME = path.join(tmpdir(), 'tw-nobody');

export const emptyEnvironment = (): NodeJS.ProcessEnv => (process.platform === 'win32' ? { SystemRoot: process.env['SystemRoot'], USERPROFILE: NO_HOME } : { PATH: '/usr/bin:/bin', HOME: NO_HOME });

/** Runs it once, outside the repository and with an almost empty environment, so nothing local can help it. */
export function runOnce([executable, ...first]: Command, args: readonly string[]): Outcome {
  const result = spawnSync(executable, [...first, ...args], { cwd: tmpdir(), encoding: 'utf8', env: emptyEnvironment(), timeout: 10_000 });
  if (result.error !== undefined) throw result.error;
  const text = (stream: string) => stream.replaceAll('\r\n', '\n');
  return { exitCode: result.status, stdout: text(result.stdout), stderr: text(result.stderr) };
}
