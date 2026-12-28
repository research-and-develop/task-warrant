/**
 * Runs the executable under test from the outside. By default that is the
 * compiled CLI. To check another implementation against the same contracts:
 *
 *   TWARRANT_TEST_COMMAND='["/path/to/twarrant"]' node scripts/test.ts contract
 *
 * The value is a JSON list: a trusted executable, then its first arguments.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

export const ROOT = path.resolve(import.meta.dirname, '..', '..', '..');
export const COMPILED_CLI = path.join(ROOT, 'dist', 'cli', 'index.js');

export interface Outcome {
  readonly exitCode: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

export function commandUnderTest(): readonly [string, ...string[]] {
  const configured = process.env['TWARRANT_TEST_COMMAND'];
  if (configured === undefined) {
    assert.ok(existsSync(COMPILED_CLI), 'dist/ is missing: run "npm run build" first');
    return [process.execPath, COMPILED_CLI];
  }
  const command: unknown = JSON.parse(configured);
  assert.ok(Array.isArray(command) && command.every((part) => typeof part === 'string'), 'TWARRANT_TEST_COMMAND must be a JSON list of strings');
  const [executable, ...args] = command;
  assert.ok(executable !== undefined, 'TWARRANT_TEST_COMMAND is empty');
  return [executable, ...args];
}

/** Runs it once, outside the repository and with an almost empty environment, so nothing local can help it. */
export function runOnce([executable, ...first]: readonly [string, ...string[]], args: readonly string[]): Outcome {
  const env = process.platform === 'win32' ? { SystemRoot: process.env['SystemRoot'] } : {};
  const result = spawnSync(executable, [...first, ...args], { cwd: tmpdir(), encoding: 'utf8', env, timeout: 10_000 });
  if (result.error !== undefined) throw result.error;
  const text = (stream: string) => stream.replaceAll('\r\n', '\n');
  return { exitCode: result.status, stdout: text(result.stdout), stderr: text(result.stderr) };
}
