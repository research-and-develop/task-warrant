/** The demo: made-up scripts, answers and targets. It opens its session by itself, so nothing in this folder can start a program or reach the vault. */
import type { Place } from '../core/servers/server.ts';
import { createEnvironment, type Environment, EVERYTHING } from '../environment/index.ts';
import { type Journal, MemoryJournal, type Runtime, systemRuntime } from '../service/index.ts';
import { demoRunner, demoScripts } from './scripts.ts';

export { madeUpSecrets } from './made-up-secrets.ts';

export const DEMO_PLACES: readonly Place[] = [{ name: 'db-01', hasLogin: true, secrets: 'all' }, { name: 'web-01', hasLogin: true, secrets: 'all' }];
/** The one client when nobody says otherwise. */
export const DEMO_CLIENT = 'agent-01';
const HOURS_8 = 8 * 60 * 60_000;

/** Open for eight hours without a sign-in: only for the quick try in one process, with nothing behind it. */
export function openDemo(clients: readonly string[] = [DEMO_CLIENT], runtime: Runtime = systemRuntime, journal: Journal = new MemoryJournal(1_000)): Environment {
  const demo = createEnvironment({ name: 'demo', scripts: () => demoScripts, places: () => DEMO_PLACES, runner: demoRunner, runtime, journal });
  const end = demo.operator.now() + HOURS_8;
  if (!demo.operator.open(end, demo.warrantsFor(clients, end, EVERYTHING), 'none')) throw new Error('the journal could not record the session, so it stays locked');
  return demo;
}
