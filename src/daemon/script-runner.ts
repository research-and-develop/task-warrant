/** Runs the copies that were trusted. The only place where the service comes together with the one that starts programs. */
import type { Runner } from '../broker/runner.ts';
import type { CliProcess } from '../cli/command.ts';
import type { Catalogue } from '../scripts/index.ts';

/** `folder` holds one folder for each run. */
export const scriptRunner = (catalogue: Catalogue, folder: string, runScript: CliProcess['runScript']): Runner => ({
  async run({ script: { checksum }, target, args }, signal) {
    // Read and compared again: what lies on the disk may have changed since it was listed.
    const script = catalogue.copy(checksum);
    return script === null ? { ended: 'not_started', why: 'copy_damaged' } : runScript({ script, target, args }, folder, signal);
  },
});
