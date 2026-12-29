/** `twarrantd` in this process, over a real pipe, with stand-ins for the terminal and the signals. */
import type { TestContext } from 'node:test';

import { systemClock } from '../../../src/cli/clock.ts';
import { main } from '../../../src/cli/main.ts';
import { runCommand } from '../../../src/cli/run-command.ts';
import { daemonCommand } from '../../../src/daemon/command.ts';
import { createDemo } from '../../../src/demo/index.ts';
import { createAgentEnd } from '../../../src/link/index.ts';
import { addKey, connect, type DataFolder, identityOf, listClients } from '../../../src/local/index.ts';
import { bufferIo, printing } from '../cli/buffer-io.ts';
import { temporaryFolder, until } from '../local/support.ts';

/** Open for everybody who has a key, as if somebody had unlocked it. */
export const openFor = (folder: DataFolder): typeof createDemo => (...parts) => {
  const demo = createDemo(...parts);
  const end = demo.operator.now() + 3_600_000;
  demo.operator.open(end, demo.warrantsFor(listClients(folder), end), 'code');
  return demo;
};

export async function start(t: Pick<TestContext, 'after'>, folder: DataFolder, create = openFor(folder)) {
  const io = bufferIo();
  const process = { stop: () => {}, uncaught: () => {}, kills: 0 };
  const command = daemonCommand((run) => { process.stop = run; }, create);
  const stdio = { ...printing(io).stdio, onUncaught: (run: () => void) => { process.uncaught = run; }, kill: () => { process.kills += 1; } };
  const exitCode = runCommand('twarrantd', command, ['--environment', 'demo', '--page-port', 'none', '--data', folder.path], { ...printing(io), stdio });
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

export const disk = (target: string) => ({ operation: 'host.disk_usage', target, arguments: { mount: '/' } });
export const nobody = new AbortController().signal;
