/**
 * Runs the scripts of `library/` on throwaway servers of each system that they know: `npm run library`, by hand, because it
 * needs Docker and the network. `npm run library -- alpine-3 secure-logins` takes only these. It starts containers of its own, and removes them.
 */
import type { Case } from './lib/library/case.ts';
import { automaticUpdates } from './lib/library/automatic-updates.ts';
import { checkServer } from './lib/library/check-server.ts';
import { secureLogins } from './lib/library/secure-logins.ts';
import { studyServer } from './lib/library/study-server.ts';
import { isSystem, type System, SYSTEMS, TestServer } from './lib/test-servers.ts';

const LIBRARY: ReadonlyMap<string, readonly Case[]> = new Map([['study-server', studyServer], ['check-server', checkServer], ['secure-logins', secureLogins], ['automatic-updates', automaticUpdates]]);

const wanted = process.argv.slice(2);
const unknown = wanted.filter((word) => !isSystem(word) && !LIBRARY.has(word));
if (unknown.length > 0) {
  console.error(`library: no such system or script: ${unknown.join(', ')}. There are ${[...Object.keys(SYSTEMS), ...LIBRARY.keys()].join(', ')}`);
  process.exit(2);
}
const systems = wanted.filter(isSystem);
const scripts = wanted.filter((word) => LIBRARY.has(word));
let failures = 0;

function report(place: string, name: string, started: number, error?: unknown): void {
  if (error !== undefined) failures += 1;
  console.log(`${error === undefined ? 'ok  ' : 'FAIL'} ${place}: ${name} (${((performance.now() - started) / 1_000).toFixed(0)} s)${error === undefined ? '' : `\n${error instanceof Error ? error.message : String(error)}`}`);
}

async function check(system: System, script: string, cases: readonly Case[]): Promise<void> {
  const place = `${system} ${script}`;
  const started = performance.now();
  let server: TestServer;
  try {
    server = await TestServer.start(system);
  } catch (error) {
    report(place, 'starts', started, error);
    return;
  }
  try {
    for (const one of cases) {
      const begun = performance.now();
      try {
        await one.check(server);
        report(place, one.name, begun);
      } catch (error) {
        report(place, one.name, begun, error);
        // Nobody knows in which state this server is now.
        return;
      }
    }
  } finally {
    await server.stop();
  }
}

const all = (systems.length === 0 ? Object.keys(SYSTEMS).filter(isSystem) : systems).flatMap((system) => [...LIBRARY].filter(([name]) => scripts.length === 0 || scripts.includes(name)).map(([name, cases]) => [system, name, cases] as const));
await Promise.all(all.map(([system, name, cases]) => check(system, name, cases)));
console.log(failures === 0 ? `library: ${all.length} servers, all as they should be` : `library: ${failures} failed`);
process.exitCode = failures === 0 ? 0 : 1;
