import path from 'node:path';

import { chosenCopy, contentText, lookInto, losesSomething } from '../backup-file.ts';
import type { CliCommand } from '../command.ts';
import { dataFolder, dataOption, UsageProblem } from '../options.ts';
import { ownCommand } from '../own-command.ts';
import { answerTo, LEFT, Stopped, stopped, withPerson } from '../person.ts';
import { signIn } from '../signing-in.ts';

/** Public: contracts/v1/service.md. */
export const restore: CliCommand = {
  name: 'restore',
  summary: 'bring your servers and secrets back from a backup',
  takes: '<file or folder>',
  options: dataOption,
  run(call) {
    const { args: [at, ...more], options } = call;
    if (at === undefined || at === '' || more.length > 0) throw new UsageProblem('say where the backup is: a folder, for its newest copy, or one file. With spaces it needs quotes');
    return withPerson('twarrant restore', call, async (session) => {
      const { terminal } = session;
      const file = await chosenCopy(path.resolve(at));
      const { desk, signed } = await signIn(session, 'servers');
      const looked = await lookInto(session, desk, file, dataFolder(options));
      for (const line of contentText(looked, file)) terminal.say(line);
      const folder = path.dirname(file);
      if (!looked.has_backup) terminal.say(`The backup goes on in ${folder}, with the same recovery key.`);
      if (signed.session === 'open') terminal.say(`This LOCKS first${signed.running > 0 ? ` and stops ${signed.running} jobs` : ''}.`);
      await confirm(terminal, losesSomething(looked));
      const { status } = await desk.ask('backup', { do: 'restore', folder });
      if (status !== 'done') throw stopped(status);
      return ['Your servers and secrets are back. Everything is locked. For your agents:', '', `   ${ownCommand(call, 'unlock')}`, ''];
    });
  },
};

/** A word, and not only Enter, when something that is here now goes. */
async function confirm(terminal: Parameters<typeof answerTo>[0], isLoss: boolean): Promise<void> {
  if (!isLoss) {
    await answerTo(terminal, 'Enter brings it back, Ctrl+C leaves everything as it is: ');
    return;
  }
  if ((await answerTo(terminal, 'This replaces what is here now. Type yes to do it, Ctrl+C leaves everything as it is: ')).trim().toLowerCase() !== 'yes') throw new Stopped(LEFT);
}
