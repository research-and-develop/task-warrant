/** `twarrantd` in this process, over a real pipe, with stand-ins for the terminal and the signals. */
import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';

import { systemClock } from '../../../src/cli/clock.ts';
import { main } from '../../../src/cli/main.ts';
import { runCommand } from '../../../src/cli/run-command.ts';
import { daemonCommand } from '../../../src/daemon/command.ts';
import type { CliProcess } from '../../../src/cli/command.ts';
import { DEMO_PLACES } from '../../../src/demo/index.ts';
import { createEnvironment, EVERYTHING } from '../../../src/environment/index.ts';
import { demoRunner, demoScripts } from '../../../src/demo/scripts.ts';
import { createAgentEnd } from '../../../src/link/index.ts';
import { addKey, connect, type DataFolder, identityOf, listClients } from '../../../src/local/index.ts';
import { bufferIo, printing } from '../cli/buffer-io.ts';
import { temporaryFolder, until } from '../local/support.ts';

/** With scripts that only seem to run, on servers that are none. */
export const madeUp: typeof createEnvironment = (parts) => createEnvironment({ ...parts, places: () => DEMO_PLACES, scripts: () => demoScripts, runner: demoRunner });

/** With everything as it is, but on those servers. */
export const placed: typeof createEnvironment = (parts) => createEnvironment({ ...parts, places: () => DEMO_PLACES });

/** Open for everybody who has a key, as if somebody had unlocked it. */
export const openFor = (folder: DataFolder): typeof createEnvironment => (parts) => {
  const demo = madeUp(parts);
  const end = demo.operator.now() + 3_600_000;
  demo.operator.open(end, demo.warrantsFor(listClients(folder), end, EVERYTHING), 'code');
  return demo;
};

export async function start(t: Pick<TestContext, 'after'>, folder: DataFolder, create = openFor(folder), runScript: CliProcess['runScript'] = () => assert.fail('nothing runs here')) {
  const io = bufferIo();
  const process = { stop: () => {}, uncaught: () => {}, kills: 0 };
  const command = daemonCommand((run) => { process.stop = run; }, create);
  const stdio = { ...printing(io).stdio, onUncaught: (run: () => void) => { process.uncaught = run; }, kill: () => { process.kills += 1; } };
  const exitCode = runCommand('twarrantd', command, ['--page-port', 'none', '--data', folder.path], { ...printing(io), stdio, runScript });
  t.after(async () => { process.stop(); await exitCode; });
  const ended = { is: false };
  void exitCode.then(() => { ended.is = true; });
  await until(() => io.stdout.length > 0 || ended.is);
  return { io, process, exitCode };
}

export function setUp(...clients: string[]): DataFolder {
  const folder = temporaryFolder();
  for (const client of clients) addKey(folder, identityOf(client));
  return folder;
}

export const agentOf = (t: Pick<TestContext, 'after'>, folder: DataFolder, client: string, onEnd = () => {}) => {
  const agent = createAgentEnd((events) => connect(folder, identityOf(client), { ...events, closed: () => { events.closed(); onEnd(); } }), systemClock);
  t.after(() => { agent.close(); });
  return agent;
};

export async function twarrant(folder: DataFolder, ...args: string[]) {
  const io = bufferIo();
  const exitCode = await main([...args, '--data', folder.path], printing(io));
  return { exitCode, out: io.stdout, err: io.stderr };
}

export const DISK = { script: 'disk-report', target: 'web-01', arguments: { limit: 80 } };
export const SLOW = { script: 'slow-report', target: 'web-01', arguments: {} };
export const nobody = new AbortController().signal;
