import type { CliCommand } from '../command.ts';
import { newPassword } from '../new-password.ts';
import { dataOption } from '../options.ts';
import { stopped, withPerson } from '../person.ts';
import { confirmStop, signIn } from '../signing-in.ts';

/** Public: contracts/v1/service.md. */
export const password: CliCommand = {
  name: 'password',
  summary: 'change the password; this also locks',
  options: dataOption,
  run: (call) =>
    withPerson('twarrant password', call, async (session) => {
      const { desk, signed } = await signIn(session, 'password');
      await confirmStop(session, signed);
      const changed = await desk.ask('password', { password: await newPassword(session.terminal) });
      if (changed.status !== 'done') throw stopped(changed.status);
      return 'The password is changed, and everything is locked.';
    }),
};
