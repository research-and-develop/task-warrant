import { randomUUID } from 'node:crypto';

import { AuditProblem, openAuditLog } from '../audit/index.ts';
import { systemClock } from '../cli/clock.ts';
import type { CliProcess } from '../cli/command.ts';
import type { CliIo } from '../cli/io.ts';
import { waitingSide } from '../core/jobs/waiting.ts';
import { createDemo, madeUpSecrets } from '../demo/index.ts';
import { auditFile, claimFolder, type DataFolder, ensureOperatorKey, keepSignIn, listClients, listen, type Listener, LocalProblem, readSignIn, runsIn, scriptStore } from '../local/index.ts';
import { Catalogue } from '../scripts/index.ts';
import { systemRuntime } from '../service/index.ts';
import { isNewer, SignIn } from '../sign-in/index.ts';
import { Desk } from './desk.ts';
import { operatorCalls } from './operator.ts';
import { type PageHost, startPage } from './page.ts';
import { tidy } from './script-desk.ts';
import { scriptRunner } from './script-runner.ts';
import { Visitors } from './visitors.ts';

interface Outside {
  readonly io: CliIo;
  /** A command as a person has to type it. */
  twarrant(args: string): string;
  /** Null: nobody wants a page. */
  readonly page: PageHost | null;
  readonly runScript: CliProcess['runScript'];
}

/**
 * Serves the demo, locked at first, until `stopped`. Then it locks again
 * and closes after that. While it serves it writes nothing: a terminal that
 * doesn't take text would hold up everything, the lock included.
 */
export async function serveDemo(folder: DataFolder, { io, twarrant, page: wanted, runScript }: Outside, stopped: Promise<void>, create = createDemo): Promise<void> {
  const claim = await claimFolder(folder);
  if (claim === null) throw new LocalProblem(`a service already runs for ${folder.path}`);
  let log: ReturnType<typeof openLog> | null = null;
  try {
    ensureOperatorKey(folder);
    const stored = readSignIn(folder);
    if (stored !== null && isNewer(stored)) throw new LocalProblem('the sign-in was written by a later version of TaskWarrant. Use that one');
    log = openLog(folder);
    const store = scriptStore(folder);
    // An unlock proves what the file of the sign-in says, and before one nothing runs.
    const scripts: Catalogue = new Catalogue(store, () => signIn.state.scripts);
    const demo = create({ scripts: () => scripts.scripts(), runner: scriptRunner(scripts, { secretOf: madeUpSecrets(randomUUID), loginTo: () => null }, runsIn(folder), runScript), runtime: systemRuntime, journal: log });
    const clock = { wall: () => Date.now(), elapsed: () => systemClock.now(), after: (ms: number, run: () => void) => systemClock.after(ms, run) };
    const signIn: SignIn = new SignIn({
      stored,
      store: (bytes) => keepSignIn(folder, bytes),
      clock,
      onWrong: (reason) => void demo.operator.record({ type: 'sign-in-failed', reason }),
    });
    await tidy(store, signIn.state);
    // Now, and not when the first agent waits for it.
    scripts.scripts();
    const started = wanted === null ? null : await startPage(wanted, signIn, clock);
    const site = started !== null && 'page' in started ? started : null;
    const visitors: Visitors = new Visitors({
      agentSide: (client) => waitingSide(demo.forClient(client), systemClock),
      operator: operatorCalls(demo.operator, signIn, () => visitors.agents, site !== null),
      desk: () => new Desk({ signIn, demo, page: site?.desk ?? null, scripts: store, keys: () => listClients(folder) }),
      now: () => systemClock.now(),
    });
    let listener: Listener | null = null;
    let unconfirmed = 0;
    try {
      listener = await listen(folder, (visitor) => visitors.admit(visitor));
      const [says, args] = NEXT[signIn.state.is];
      const lines = ['twarrantd: serving the demo environment, locked', '', `   Folder  ${folder.path}`, ...pageLine(wanted, started), '   Stop    Ctrl+C', '', `${says} In another terminal:`, '', `   ${twarrant(args)}`, ''];
      for (const line of lines) io.out(line);
      await stopped;
    } finally {
      // Also when nobody could come in: the log must not look as if this had been killed.
      signIn.stop();
      ({ unconfirmed } = await demo.operator.lock());
      await Promise.all([listener?.close(), site?.page.close()]);
      demo.operator.noteStop();
    }
    io.out(`twarrantd: locked and stopped${unconfirmed === 0 ? '' : `; ${unconfirmed} jobs did not confirm that they stopped`}`);
  } finally {
    // Before the folder is free: the next service must find the log at rest.
    log?.close();
    claim.release();
  }
}

/** Said when there is none although somebody wanted it: another program that has the port could show a false page there. */
function pageLine(wanted: PageHost | null, started: Awaited<ReturnType<typeof startPage>> | null): readonly string[] {
  if (wanted === null || started === null) return [];
  if ('page' in started) return [`   Page    ${started.page.address}`];
  return [`   Page    NONE: ${started.why === 'EADDRINUSE' ? `another program has port ${wanted.port}` : `port ${wanted.port} can't be used (${started.why})`}. Choose another one with --page-port`];
}

const NEXT = {
  none: ['There is no sign-in yet.', 'setup'],
  damaged: ['The sign-in is damaged, so nothing can be opened. This says what to do.', 'unlock'],
  ready: ['Open it for the agents of the last time, or add --all.', 'unlock'],
} as const;

/** Without a log there is no service: nobody could see later what it did. */
function openLog(folder: DataFolder): ReturnType<typeof openAuditLog> {
  try {
    return openAuditLog(auditFile(folder), systemRuntime.now());
  } catch (error) {
    throw error instanceof AuditProblem ? new LocalProblem(error.message) : error;
  }
}
