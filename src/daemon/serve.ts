import { AuditProblem, openAuditLog } from '../audit/index.ts';
import { systemClock } from '../cli/clock.ts';
import type { CliIo } from '../cli/io.ts';
import { waitingSide } from '../core/jobs/waiting.ts';
import { createDemo } from '../demo/index.ts';
import { auditFile, claimFolder, type DataFolder, ensureOperatorKey, listClients, listen, type Listener, LocalProblem } from '../local/index.ts';
import { systemRuntime } from '../service/index.ts';
import { operatorCalls } from './operator.ts';
import { Visitors } from './visitors.ts';

/**
 * Serves the demo to every agent that has a key, until `stopped`. Then it locks
 * first and closes after. While it serves it writes nothing: a terminal that
 * doesn't take text would hold up everything, the lock included.
 */
export async function serveDemo(folder: DataFolder, io: CliIo, stopped: Promise<void>, create = createDemo): Promise<void> {
  const claim = await claimFolder(folder);
  if (claim === null) throw new LocalProblem(`a service already runs for ${folder.path}`);
  let log: ReturnType<typeof openLog> | null = null;
  try {
    ensureOperatorKey(folder);
    const clients = listClients(folder);
    log = openLog(folder);
    const demo = create(clients, systemRuntime, log);
    const visitors: Visitors = new Visitors({
      agentSide: (client) => waitingSide(demo.forClient(client), systemClock),
      operator: operatorCalls(demo.operator, () => visitors.agents),
      now: () => systemClock.now(),
    });
    let listener: Listener | null = null;
    let unconfirmed = 0;
    try {
      listener = await listen(folder, (visitor) => visitors.admit(visitor));
      io.out(`twarrantd: serving the demo environment to ${clients.length === 0 ? 'nobody yet' : clients.join(', ')}. Folder: ${folder.path}`);
      if (clients.length === 0) io.out('twarrantd: give an agent a key with "twarrant clients add <name>", then start this again');
      await stopped;
    } finally {
      // Also when nobody could come in: the log must not look as if this had been killed.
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

/** Without a log there is no service: nobody could see later what it did. */
function openLog(folder: DataFolder): ReturnType<typeof openAuditLog> {
  try {
    return openAuditLog(auditFile(folder), systemRuntime.now());
  } catch (error) {
    throw error instanceof AuditProblem ? new LocalProblem(error.message) : error;
  }
}
