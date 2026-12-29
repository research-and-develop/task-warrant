import type { CliCommand } from '../command.ts';
import { newPassword } from '../new-password.ts';
import { handOver } from '../new-factor.ts';
import { dataOption } from '../options.ts';
import { ownCommand } from '../own-command.ts';
import { Stopped, stopped, withPerson } from '../signing-in.ts';

const EXISTS = 'there is a sign-in already. "twarrant password" and "twarrant second-factor new" change it';

/** Public: contracts/v1/service.md. */
export const setup: CliCommand = {
  name: 'setup',
  summary: 'choose the password and the second factor, once',
  options: dataOption,
  run: (call) =>
    withPerson('twarrant setup', call, async ({ terminal, summary, desk: connect }) => {
      if (summary.sign_in === 'ready') throw new Stopped(EXISTS);
      if (summary.sign_in !== 'none') throw stopped('damaged');
      const password = await newPassword(terminal);
      const desk = await connect();
      const begun = await desk.ask('set_up', { password });
      if (begun.status === 'exists') throw new Stopped(EXISTS);
      if (begun.status !== 'secret') throw stopped(begun.status);
      await handOver(terminal, desk, begun.secret);
      return ['The sign-in is set up. Now let your agents work:', '', `   ${ownCommand(call, 'unlock --all')}`, ''];
    }),
};
