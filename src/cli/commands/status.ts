import { askSummary, FORMAT, type Summary } from '../../link/index.ts';
import { systemClock } from '../clock.ts';
import type { CliCommand } from '../command.ts';
import { EXIT } from '../exit-code.ts';
import type { CliIo } from '../io.ts';
import { dataFolder, dataOption } from '../options.ts';
import { ownCommand } from '../own-command.ts';
import { connectAsOperator, WHY } from '../service.ts';
import { counted } from '../count-text.ts';

/** Public: contracts/v1/service.md. No names, because an agent with a shell can run this too. */
export const status: CliCommand = {
  name: 'status',
  summary: 'show whether the service is open, and how much is going on',
  options: dataOption,
  async run(call) {
    const { io, options } = call;
    const asked = await askSummary(connectAsOperator(dataFolder(options)), systemClock);
    if (!asked.ok) {
      io.err(`twarrant status: ${WHY[asked.reason]}`);
      return EXIT.failed;
    }
    print(io, asked.answer, ownCommand(call, 'setup'));
    return EXIT.ok;
  },
};

function print(io: CliIo, summary: Summary, setup: string): void {
  const row = (label: string, text: string) => {
    io.out(`${label.padEnd(15)}${text}`);
  };
  row('session', `${summary.status}${summary.until === null ? '' : `, until ${summary.until}`}`);
  if (summary.sign_in === 'none') row('sign-in', `not set up. Run: ${setup}`);
  if (summary.sign_in === 'damaged') row('sign-in', 'DAMAGED: "twarrant unlock" says what to do');
  if (summary.sign_in === 'ready' && summary.second_factor === 'off') row('second factor', 'OFF');
  row('agents', `${summary.agents} connected`);
  row('jobs', `${summary.running} running${summary.waiting > 0 ? `, ${summary.waiting} waiting for their turn` : ''}`);
  if (summary.unconfirmed > 0) row('unconfirmed', `${counted(summary.unconfirmed, 'job')} stopped, but the targets did not confirm it`);
  if (summary.unrecorded > 0) row('unrecorded', `${counted(summary.unrecorded, 'event')} could not be recorded`);
  if (summary.log_full > 0) row('log full', `for ${counted(summary.log_full, 'agent')}: no jobs until you begin a new log. "twarrant audit" shows for whom`);
  if (summary.format !== FORMAT) row('version', 'the service and this command differ: restart twarrantd and the agents');
}
