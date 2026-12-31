/**
 * Runs the test suite: `node scripts/test.ts [part of a path]…`.
 *
 * Node's own runner reports success when a glob matches nothing, when a test
 * file contains no tests, and when tests are skipped. Here each of those fails,
 * so green means that every test really ran.
 */
import { spawnSync } from 'node:child_process';
import { globSync } from 'node:fs';
import path from 'node:path';
import { run } from 'node:test';
import { dot } from 'node:test/reporters';

import { ROOT as REPOSITORY } from './lib/paths.ts';

/** Another folder with tests in it, to test this script itself. */
const ROOT = process.env['TWARRANT_TEST_ROOT'] ?? REPOSITORY;

const SUITES = ['guards', 'unit', 'integration'];
const FILE_TIMEOUT_MS = 60_000;
/** Several times what all of them take. Node waits for ever for a file whose output somebody still holds. */
const ALL_TIMEOUT_MS = 300_000;

const filters = process.argv.slice(2);
const all = globSync('tests/**/*.test.ts', { cwd: ROOT }).map((file) => file.split(path.sep).join('/'));
const wanted = filters.length > 0 ? filters : SUITES.map((suite) => `tests/${suite}/`);
const unmatched = wanted.filter((part) => !all.some((file) => file.includes(part)));
if (unmatched.length > 0) {
  console.error(`no test file matches: ${unmatched.join(', ')}`);
  process.exit(1);
}

const files = all.filter((file) => filters.length === 0 || filters.some((part) => file.includes(part)));
const problems: string[] = [];
let passed = 0;
let failed = 0;

/** On GitHub the log takes a login, and notes don't. Tests hold nothing secret. */
function note(name: string, { cause, message }: Error): void {
  const why = cause instanceof Error ? cause.message : message;
  const escaped = `${name}\n${why.slice(0, 2_000)}`.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
  console.log(`\n::error title=Test failed::${escaped}`);
}

const stream = run({ files: files.map((file) => path.join(ROOT, file)), concurrency: true, timeout: FILE_TIMEOUT_MS });
stream.on('test:fail', (event) => {
  if (event.details.type !== 'suite') {
    failed += 1;
    if (process.env['GITHUB_ACTIONS'] === 'true') note(event.name, event.details.error);
  }
  // A describe block can also fail by itself, and then none of its tests ever ran.
  else problems.push(`failed: ${event.name}`);
});
stream.on('test:pass', (event) => {
  // A file without tests is reported as one passed test named after the file.
  if (event.file !== undefined && path.resolve(event.name) === path.resolve(event.file)) problems.push(`no tests in ${event.name}`);
  else if (event.skip !== undefined || event.todo !== undefined) problems.push(`skipped: ${event.name}`);
  else if (event.details.type !== 'suite') passed += 1;
});
stream.compose(dot).pipe(process.stdout);

const open = new Map(files.map((file) => [path.join(ROOT, file), 'nothing yet']));
stream.on('test:complete', (event) => {
  if (event.file !== undefined && open.has(event.file)) open.set(event.file, event.name);
});
stream.on('test:summary', (event) => {
  if (event.file !== undefined) open.delete(event.file);
});
setTimeout(() => {
  const still = [...open].map(([file, last]) => `${path.relative(ROOT, file)}, after: ${last}`);
  problems.push(`stopped after ${ALL_TIMEOUT_MS / 1000} s. Not at their end:`, ...still);
  if (process.env['GITHUB_ACTIONS'] === 'true') note('the tests hang', new Error([...still, ...running()].join('\n')));
  process.exit(1);
}, ALL_TIMEOUT_MS).unref();

/** What may hold the output. */
function running(): readonly string[] {
  if (process.platform !== 'win32') return [];
  const list = 'Get-CimInstance Win32_Process | Where-Object { $_.Name -match "^(node|bash|sh|powershell|winpty|winpty-agent|sleep|ssh|git|nohup|yes)[.-]" } | ForEach-Object { "$($_.ProcessId) <- $($_.ParentProcessId) $($_.Name) " + "$($_.CommandLine)".Replace([char]10, [char]32).PadRight(110).Substring(0, 110) }';
  return spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', list], { encoding: 'utf8', timeout: 30_000 }).stdout.split(/\r?\n/);
}

process.on('exit', () => {
  if (failed > 0) problems.push(`${failed} tests failed`);
  if (passed === 0) problems.push('no test passed');
  console.log(`${passed} tests passed in ${files.length} files`);
  if (problems.length === 0) return;
  console.error(problems.join('\n'));
  process.exitCode = 1;
});
