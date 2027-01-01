import path from 'node:path';

import type { Answers, Asked } from '../../core/operator/desk.ts';
import type { Copy } from '../../core/backup/asked.ts';
import { readCopyName } from '../../core/backup/copies.ts';
import { askServers, type FarDesk } from '../../link/index.ts';
import { carry } from '../backup-folder.ts';
import { chosenCopy, contentText, lookInto, mustBeWritable, newestIn } from '../backup-file.ts';
import { systemClock } from '../clock.ts';
import type { CliCommand, CommandCall } from '../command.ts';
import { EXIT, type ExitCode } from '../exit-code.ts';
import { dataFolder, dataOption, flag, UsageProblem } from '../options.ts';
import { answerTo, LEFT, QUESTIONS, type Session, Stopped, stopped, tooOften, withPerson } from '../person.ts';
import { connectAsOperator, WHY } from '../service.ts';
import { signIn } from '../signing-in.ts';

/** Public: contracts/v1/service.md. */
export const backup: CliCommand = {
  name: 'backup',
  summary: 'copy servers and secrets, encrypted, to a folder of yours',
  takes: '[on <folder>|off|check [file]]',
  options: { 'new-key': { type: 'boolean' }, ...dataOption },
  run(call) {
    const { args: [action, at, ...more], options } = call;
    const isNewKey = flag(options, 'new-key');
    if (more.length > 0 || (action === 'off' && at !== undefined)) throw new UsageProblem('that is too much. A folder with spaces needs quotes');
    if (isNewKey && action !== 'on') throw new UsageProblem('--new-key goes with "backup on"');
    if (action === undefined) return state(call);
    if (action === 'off') return off(call);
    if (action === 'check') return check(call, at);
    if (action !== 'on') throw new UsageProblem('say what to do: on, off or check. Without that it says how the backup stands');
    if (at === undefined || at === '') throw new UsageProblem('say where the copies go: twarrant backup on <folder>. Best one that is not only on this computer');
    return on(call, path.resolve(at), isNewKey);
  },
};

/** Without a sign-in, so only while it is open. Makes up for a copy that is missing. */
async function state(call: CommandCall): Promise<ExitCode> {
  const { io, options } = call;
  const data = dataFolder(options);
  const asked = await askServers(connectAsOperator(data), systemClock);
  if (!asked.ok || asked.answer.status === 'locked') {
    io.err(`twarrant backup: ${asked.ok ? 'locked, so nobody can see how it stands. "twarrant unlock" says it too' : WHY[asked.reason]}`);
    return EXIT.failed;
  }
  const { copy } = asked.answer;
  if (copy === null) {
    for (const line of ['no backup. If this computer or your password is lost, so are your servers\' keys and secrets. Switch it on:', '', '   twarrant backup on <folder>', '']) io.out(line);
    return EXIT.ok;
  }
  const result = await carry(data, copy);
  io.out(`folder   ${copy.folder}`);
  io.out(`newest   ${typeof result === 'object' ? 'NOT THERE' : `${aboutName(copy)}${result === 'written' ? ', written just now' : ''}`}`);
  if (typeof result !== 'object') return EXIT.ok;
  io.err(`twarrant backup: ${result.why}`);
  return EXIT.failed;
}

const aboutName = ({ name }: Copy): string => {
  const read = readCopyName(name);
  return `${name}${read === null ? '' : `, number ${read.number} of ${read.day}`}`;
};

const on = (call: CommandCall, folder: string, isNewKey: boolean): Promise<ExitCode> =>
  withPerson('twarrant backup', call, async (session) => {
    await mustBeWritable(folder, dataFolder(call.options));
    const { desk } = await signIn(session, 'servers');
    const before = await ask(desk, { do: 'state' }, 'state');
    const keeps = before.copy !== null && !isNewKey;
    if (keeps) await ask(desk, { do: 'on', folder, key: null }, 'done');
    else await handOverKey(session, desk, folder);
    return [
      `Backup is on. Each change goes to ${folder} from now on${keeps ? ', with the same recovery key' : ''}.`,
      ...(before.copy !== null && isNewKey ? ['The copies from before stay where they are, and only the key from before opens them.'] : []),
    ];
  });

/** The key counts only once it was given back: a backup whose key nobody kept is none. */
async function handOverKey({ terminal }: Session, desk: FarDesk, folder: string): Promise<void> {
  const { key } = await ask(desk, { do: 'new_key' }, 'key');
  terminal.aside();
  for (const line of ['Your recovery key. It opens the backup, also without this computer, your password and your phone:', '', `  ${key.slice(0, 34)}`, `  ${key.slice(35)}`, '', 'Keep both lines in your password manager or on paper, never beside the backup.', 'It is shown only now. Without it nobody can open the backup, not even you.', '']) terminal.say(line);
  for (let tried = 0; tried < QUESTIONS; tried++) {
    const typed = await answerTo(terminal, 'Paste it here from where you keep it now: ', 'hidden');
    // Copied as two lines, only the first one arrives.
    const given = await desk.ask('backup', { do: 'on', folder, key: typed });
    if (given.status === 'done') return;
    if (given.status !== 'bad_key') throw stopped(given.status);
    terminal.say('That is not this key. It has 14 groups of four characters, in one line.');
  }
  throw tooOften();
}

const off = (call: CommandCall): Promise<ExitCode> =>
  withPerson('twarrant backup', call, async (session) => {
    const { desk } = await signIn(session, 'servers');
    const { copy } = await ask(desk, { do: 'state' }, 'state');
    if (copy === null) throw new Stopped(`there is no backup. ${LEFT}`);
    await answerTo(session.terminal, `From now on no change goes to ${copy.folder}. Enter switches the backup off, Ctrl+C leaves it: `);
    await ask(desk, { do: 'off' }, 'done');
    return `Backup is off. The copies in ${copy.folder} stay, and your recovery key still opens them.`;
  });

const check = (call: CommandCall, at: string | undefined): Promise<ExitCode> =>
  withPerson('twarrant backup', call, async (session) => {
    const { desk } = await signIn(session, 'servers');
    const { copy } = await ask(desk, { do: 'state' }, 'state');
    if (at === undefined && copy === null) throw new Stopped(`there is no backup. ${LEFT}`);
    const file = at === undefined && copy !== null ? await newestIn(copy.folder, readCopyName(copy.name)?.id ?? null) : await chosenCopy(path.resolve(at ?? ''));
    const looked = await lookInto(session, desk, file, dataFolder(call.options));
    return [...contentText(looked, file), 'Your key opens it. Nothing was changed.'];
  });

type With<S extends string> = Extract<Answers['backup'], { readonly status: S }>;

/** The answer, when it is the one that was expected. */
async function ask<const S extends Answers['backup']['status']>(desk: FarDesk, input: Asked['backup'], wanted: S): Promise<With<S>> {
  const answer = await desk.ask('backup', input);
  if (!is(answer, wanted)) throw stopped(answer.status);
  return answer;
}
const is = <const S extends string>(answer: { readonly status: string }, wanted: S): answer is With<S> => answer.status === wanted;
