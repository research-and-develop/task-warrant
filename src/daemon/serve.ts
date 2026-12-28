import { systemClock } from '../cli/clock.ts';
import type { CliIo } from '../cli/io.ts';
import { waitingSide } from '../core/jobs/waiting.ts';
import { createDemo } from '../demo/index.ts';
import { claimFolder, type DataFolder, ensureOperatorKey, listClients, listen, LocalProblem } from '../local/index.ts';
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
  try {
    ensureOperatorKey(folder);
    const clients = listClients(folder);
    const demo = create(clients);
    const visitors: Visitors = new Visitors({
      agentSide: (client) => waitingSide(demo.forClient(client), systemClock),
      operator: operatorCalls(demo.operator, () => visitors.agents),
      now: () => systemClock.now(),
    });
    const listener = await listen(folder, (visitor) => visitors.admit(visitor));
    io.out(`twarrantd: serving the demo environment to ${clients.length === 0 ? 'nobody yet' : clients.join(', ')}. Folder: ${folder.path}`);
    if (clients.length === 0) io.out('twarrantd: give an agent a key with "twarrant clients add <name>", then start this again');
    await stopped;
    const { unconfirmed } = await demo.operator.lock();
    await listener.close();
    io.out(`twarrantd: locked and stopped${unconfirmed === 0 ? '' : `; ${unconfirmed} jobs did not confirm that they stopped`}`);
  } finally {
    claim.release();
  }
}
