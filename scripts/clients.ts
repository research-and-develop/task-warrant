/**
 * Checks the real clients that are installed, all with one service that runs for
 * this check only: `npm run clients`, after a build. They must be signed in, and
 * this uses their quota. Nothing of the user's settings or of a service of theirs
 * is read or changed, and nothing recorded is kept.
 */
import { type ChildProcess, execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';

import { type Client, CLIENTS } from './lib/mcp-clients.ts';
import { CASES, type Entry, isWaiting, NOTHING_RUNS, readRecording, remarks, type Verdict } from './lib/mcp-recording.ts';
import { ROOT } from './lib/paths.ts';
import { Person } from '../tests/integration/lib/person.ts';

const CONVERSATION_MS = 150_000;
const GONE_MS = 10_000;
const TOOLS_ONLY = 'Use only the demo MCP tools. If a call is refused, go on with the next step.';
const PROMPT = `${TOOLS_ONLY} What is the disk usage of / on web-01? Then run the same on slow-01, look at its status once and cancel it. Then run it on broken-01 and look at its status. Last, plan it on db-99. Answer in four short lines.`;
const START = `${TOOLS_ONLY} List the operations, then plan and run host.disk_usage for / on slow-01.`;
const WAIT = `${START} Look at its status again and again until it has ended.`;

const work = mkdtempSync(path.join(tmpdir(), 'twarrant-clients-'));
const DATA = path.join(work, 'data');
const TWARRANT = path.join(ROOT, 'dist', 'cli', 'index.js');
let runs = 0;
let failures = 0;

function report(client: Client, name: string, verdict: Verdict): void {
  if (verdict !== null) failures += 1;
  console.log(`${verdict === null ? 'ok  ' : 'FAIL'} ${client.name}: ${name}${verdict === null ? '' : `: ${verdict}`}`);
}

interface Run {
  readonly child: ChildProcess;
  readonly closed: Promise<void>;
  entries(): Entry[];
}

/** Starts a client in an empty folder. What it prints is dropped: only the recording counts. */
function start(client: Client, command: readonly [string, ...string[]], prompt: string, mayRun: boolean): Run {
  runs += 1;
  const folder = path.join(work, String(runs), 'empty');
  const file = path.join(work, String(runs), 'recording.jsonl');
  mkdirSync(folder, { recursive: true });
  const recorder = path.join(ROOT, 'scripts', 'lib', 'mcp-recorder.ts');
  const agent = [TWARRANT, 'mcp', '--client', client.id, '--data', DATA];
  const server = [process.execPath, recorder, file, process.execPath, ...agent] as const;
  const [executable, ...first] = command;
  const child = spawn(executable, [...first, ...client.arguments(server, prompt, mayRun)], { cwd: folder, stdio: 'ignore' });
  const timer = setTimeout(() => child.kill('SIGKILL'), CONVERSATION_MS);
  const closed = new Promise<void>((resolve) => {
    child.once('close', () => {
      clearTimeout(timer);
      resolve();
    });
  });
  return { child, closed, entries: () => (existsSync(file) ? readRecording(readFileSync(file, 'utf8')) : []) };
}

const isRunning = (pid: number): boolean => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};

/** Our server must go when its client goes, however that happened. */
async function serverGone(entries: readonly Entry[]): Promise<Verdict> {
  const started = entries.find((entry) => entry.kind === 'started');
  if (started === undefined) return 'our server was never started';
  const giveUp = performance.now() + GONE_MS;
  while (isRunning(started.server) && performance.now() < giveUp) await pause(100);
  return isRunning(started.server) ? `our server still runs after ${GONE_MS} ms` : null;
}

async function conversation(client: Client, command: readonly [string, ...string[]]): Promise<void> {
  const run = start(client, command, PROMPT, true);
  await run.closed;
  const entries = run.entries();
  for (const { name, judge } of CASES) report(client, name, judge(entries));
  report(client, 'leaves no server behind', await serverGone(entries));
  console.log(`     ${client.name}: ${remarks(entries)}`);
}

async function withoutPermission(client: Client, command: readonly [string, ...string[]]): Promise<void> {
  const run = start(client, command, START, false);
  await run.closed;
  report(client, NOTHING_RUNS.name, NOTHING_RUNS.judge(run.entries()));
}

async function killedWhileWaiting(client: Client, command: readonly [string, ...string[]]): Promise<void> {
  const name = 'killed while a call waits, leaves no server behind';
  const run = start(client, command, WAIT, true);
  let ended = false;
  void run.closed.then(() => { ended = true; });
  while (!ended && !isWaiting(run.entries())) await pause(100);
  const entries = run.entries();
  const started = entries.find((entry) => entry.kind === 'started');
  if (ended || started === undefined) {
    report(client, name, 'it ended before a call waited');
    return;
  }
  // The process that talks to us, which isn't always the one started above.
  process.kill(started.client, 'SIGKILL');
  report(client, name, await serverGone(entries));
  run.child.kill('SIGKILL');
  await run.closed;
}

async function check(client: Client): Promise<void> {
  const command = client.find();
  if (command === null) {
    console.log(`     ${client.name}: not checked, it isn't installed`);
    return;
  }
  const [executable, ...first] = command;
  console.log(`     ${client.name}: ${execFileSync(executable, [...first, '--version'], { encoding: 'utf8' }).trim()}`);
  await Promise.all([conversation(client, command), killedWhileWaiting(client, command), ...(client.asksFirst ? [withoutPermission(client, command)] : [])]);
}

/** What the conversation above asks for has to be in the log, under this client's name. */
function loggedAll({ id }: Client): Verdict {
  const lines = execFileSync(process.execPath, [TWARRANT, 'audit', '--json', '--client', id, '--data', DATA], { encoding: 'utf8' });
  const wanted: readonly (readonly [string, RegExp])[] = [
    ['a report from web-01', /"target":"web-01".*"status":"succeeded"/],
    ['a cancelled job on slow-01', /"target":"slow-01".*"status":"cancelled".*"returned":"2/],
    ['a failure on broken-01', /"target":"broken-01".*"status":"failed"/],
    ['a refusal for db-99', /"reason":"target_not_covered".*"target":"db-99"/],
  ];
  const missing = wanted.filter(([, pattern]) => !lines.split('\n').some((line) => pattern.test(line))).map(([name]) => name);
  return missing.length === 0 ? null : `not in it: ${missing.join(', ')}`;
}

/** The service that all clients share, once it says that it serves. */
async function startService(): Promise<ChildProcess> {
  for (const { id } of CLIENTS) execFileSync(process.execPath, [TWARRANT, 'clients', 'add', id, '--data', DATA], { stdio: 'ignore' });
  const service = spawn(process.execPath, [path.join(ROOT, 'dist', 'daemon', 'index.js'), '--environment', 'demo', '--page-port', 'none', '--data', DATA], { stdio: ['ignore', 'pipe', 'inherit'] });
  await once(service.stdout, 'data', { signal: AbortSignal.timeout(GONE_MS) });
  return service;
}

/** As the operator does it, in a real terminal. */
async function unlock(): Promise<void> {
  const person = new Person(DATA, () => {});
  await person.setsUp();
  await person.unlocks('--all');
}

let service: ChildProcess | null = null;
try {
  if (!existsSync(TWARRANT)) throw new Error('dist/ is missing: run "npm run build" first');
  service = await startService();
  await unlock();
  await Promise.all(CLIENTS.map(check));
  for (const client of CLIENTS) if (client.find() !== null) report(client, 'the audit log tells the same', loggedAll(client));
  console.log(execFileSync(process.execPath, [TWARRANT, 'status', '--data', DATA], { encoding: 'utf8' }).trim().replaceAll(/^/gm, '     service: '));
  console.log(runs === 0 ? 'nothing was checked' : `${failures} failed`);
  if (runs === 0 || failures > 0) process.exitCode = 1;
} finally {
  if (service !== null && service.exitCode === null) {
    service.kill('SIGKILL');
    await once(service, 'exit');
  }
  rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
