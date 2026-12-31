import { SCRIPT_NAME } from '../../core/scripts/header.ts';
import type { CliCommand } from '../command.ts';
import { dataOption, UsageProblem } from '../options.ts';
import { LEFT, Stopped, stopped, withPerson } from '../person.ts';
import { signIn } from '../signing-in.ts';

/** Public: contracts/v1/scripts.md. */
export const untrust: CliCommand = {
  name: 'untrust',
  summary: 'take the trust in scripts back',
  takes: '<script>...',
  options: dataOption,
  run(call) {
    const { args } = call;
    if (args.length === 0 || args.length > 500 || !args.every((name) => SCRIPT_NAME.test(name))) throw new UsageProblem('name the scripts. "twarrant scripts" shows them');
    return withPerson('twarrant untrust', call, async (session) => {
      const { desk } = await signIn(session, 'trust');
      const { status } = await desk.ask('untrust', { names: args });
      if (status === 'unknown') throw new Stopped(`not all of these are trusted, and ${LEFT}. "twarrant scripts" shows them`);
      if (status !== 'done') throw stopped(status);
      return `No longer trusted: ${args.join(', ')}. Where one was running, it was told to stop.`;
    });
  },
};
