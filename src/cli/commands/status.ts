import { askSummary, FORMAT, type Summary } from '../../link/index.ts';
import { systemClock } from '../clock.ts';
import type { CliCommand } from '../command.ts';
import { EXIT } from '../exit-code.ts';
import type { CliIo } from '../io.ts';
import { dataFolder, dataOption } from '../options.ts';
import { connectAsOperator, WHY } from '../service.ts';

/** Public: contracts/v1/service.md. No names, because an agent with a shell can run this too. */
export const status: CliCommand = {
  name: 'status',
  summary: 'show whether the service is open, and how much is going on',
  options: dataOption,
  async run({ io, options }) {
    const asked = await askSummary(connectAsOperator(dataFolder(options)), systemClock);
    if (!asked.ok) {
      io.err(`twarrant status: ${WHY[asked.reason]}`);
      return EXIT.failed;
    }
    print(io, asked.answer);
    return EXIT.ok;
  },
};

function print(io: CliIo, summary: Summary): void {
  io.out(`session      ${summary.status}${summary.until === null ? '' : `, until ${summary.until}`}`);
  if (summary.sign_in === 'none') io.out('sign-in      not set up: run "twarrant setup"');
  if (summary.sign_in === 'damaged') io.out('sign-in      DAMAGED: "twarrant unlock" says what to do');
  if (summary.sign_in === 'ready' && summary.second_factor === 'off') io.out('second factor OFF');
  io.out(`agents       ${summary.agents} connected`);
  io.out(`jobs         ${summary.running} running`);
  if (summary.unconfirmed > 0) io.out(`unconfirmed  ${summary.unconfirmed} jobs were stopped, but their targets did not confirm it`);
  if (summary.unrecorded > 0) io.out(`unrecorded   ${summary.unrecorded} events could not be recorded`);
  if (summary.log_full > 0) io.out(`log full     for ${summary.log_full} agents: their jobs don't start until you begin a new log. "twarrant audit" shows which`);
  if (summary.format !== FORMAT) io.out('version      the service and this command are of different versions: restart twarrantd and the agents');
}
