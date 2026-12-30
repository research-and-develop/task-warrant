import { askLock } from '../../link/index.ts';
import { systemClock } from '../clock.ts';
import type { CliCommand } from '../command.ts';
import { EXIT } from '../exit-code.ts';
import { dataFolder, dataOption } from '../options.ts';
import { connectAsOperator, WHY } from '../service.ts';

/** Much longer than for anything else: when somebody floods the service, that is when a lock is needed. */
const KEEP_TRYING_MS = 30_000;

/** Public: contracts/v1/service.md. */
export const lock: CliCommand = {
  name: 'lock',
  summary: 'end all jobs and take back what every agent may do, at once',
  options: dataOption,
  async run({ io, options }) {
    const asked = await askLock(connectAsOperator(dataFolder(options), KEEP_TRYING_MS), systemClock, KEEP_TRYING_MS);
    if (!asked.ok) {
      io.err(`twarrant lock: ${asked.reason === 'not_running' ? 'nothing to lock' : 'NOT locked'}: ${WHY[asked.reason]}${asked.reason === 'no_answer' ? '. Ctrl+C in the window of twarrantd locks too' : ''}`);
      return EXIT.failed;
    }
    io.out('locked');
    const { unconfirmed } = asked.answer;
    if (unconfirmed > 0) io.err(`twarrant lock: ${unconfirmed} jobs did not confirm that they stopped: something may still run on their targets`);
    return EXIT.ok;
  },
};
