import { AuditProblem, openAuditLog } from '../audit/index.ts';
import { systemClock } from '../cli/clock.ts';
import type { CliIo } from '../cli/io.ts';
import { waitingSide } from '../core/jobs/waiting.ts';
import { createDemo } from '../demo/index.ts';
import { auditFile, claimFolder, type DataFolder, ensureOperatorKey, keepSignIn, listClients, listen, type Listener, LocalProblem, readSignIn } from '../local/index.ts';
import { systemRuntime } from '../service/index.ts';
import { SignIn } from '../sign-in/index.ts';
import { Desk } from './desk.ts';
import { operatorCalls } from './operator.ts';
import { Visitors } from './visitors.ts';

/**
 * Serves the demo, locked at first, until `stopped`. Then it locks again
 * and closes after that. While it serves it writes nothing: a terminal that
 * doesn't take text would hold up everything, the lock included.
 */
export async function serveDemo(folder: DataFolder, io: CliIo, stopped: Promise<void>, create = createDemo): Promise<void> {
  const claim = await claimFolder(folder);
  if (claim === null) throw new LocalProblem(`a service already runs for ${folder.path}`);
  let log: ReturnType<typeof openLog> | null = null;
  try {
    ensureOperatorKey(folder);
    const stored = readSignIn(folder);
    log = openLog(folder);
    const demo = create(systemRuntime, log);
    const signIn = new SignIn({
      stored,
      store: (bytes) => keepSignIn(folder, bytes),
      clock: { wall: () => Date.now(), elapsed: () => systemClock.now(), after: (ms, run) => systemClock.after(ms, run) },
      onWrong: (reason) => void demo.operator.record({ type: 'sign-in-failed', reason }),
    });
    const visitors: Visitors = new Visitors({
      agentSide: (client) => waitingSide(demo.forClient(client), systemClock),
      operator: operatorCalls(demo.operator, signIn, () => visitors.agents),
      desk: () => new Desk({ signIn, demo, keys: () => listClients(folder) }),
      now: () => systemClock.now(),
    });
    let listener: Listener | null = null;
    let unconfirmed = 0;
    try {
      listener = await listen(folder, (visitor) => visitors.admit(visitor));
      io.out(`twarrantd: serving the demo environment, locked. Folder: ${folder.path}`);
      io.out(`twarrantd: ${NEXT[signIn.state.is]}`);
      await stopped;
    } finally {
      // Also when nobody could come in: the log must not look as if this had been killed.
      signIn.stop();
      ({ unconfirmed } = await demo.operator.lock());
      await listener?.close();
      demo.operator.noteStop();
    }
    io.out(`twarrantd: locked and stopped${unconfirmed === 0 ? '' : `; ${unconfirmed} jobs did not confirm that they stopped`}`);
  } finally {
    // Before the folder is free: the next service must find the log at rest.
    log?.close();
    claim.release();
  }
}

const NEXT = {
  none: 'there is no sign-in yet. In another terminal: twarrant setup',
  damaged: 'the sign-in is damaged, so nothing can be opened. "twarrant unlock" says what to do',
  ready: 'to open it, in another terminal: twarrant unlock',
} as const;

/** Without a log there is no service: nobody could see later what it did. */
function openLog(folder: DataFolder): ReturnType<typeof openAuditLog> {
  try {
    return openAuditLog(auditFile(folder), systemRuntime.now());
  } catch (error) {
    throw error instanceof AuditProblem ? new LocalProblem(error.message) : error;
  }
}
