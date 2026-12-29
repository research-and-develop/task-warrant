import { APP, isPasskeyName } from '../../core/operator/desk.ts';
import type { FarDesk } from '../../link/index.ts';
import type { CliCommand, CommandCall } from '../command.ts';
import { counted } from '../count-text.ts';
import { handOver } from '../new-factor.ts';
import { signInOnPage, waitFor } from '../on-page.ts';
import { dataOption, UsageProblem } from '../options.ts';
import { answerTo, LEFT, type Session, Stopped, stopped, withPerson } from '../person.ts';
import { confirmStop, mustBeReady, sayWhatHappened, signIn } from '../signing-in.ts';
import { localTime } from '../time-text.ts';

const LOCKED = 'everything is locked';
const IS_OFF = 'the second factor is off. "twarrant second-factor new" turns it on, with an app and recovery codes; a passkey comes after that';

async function factorsAt(desk: FarDesk) {
  const factors = await desk.ask('factors', {});
  if (factors.status !== 'factors') throw stopped(factors.status);
  return factors;
}

async function show(session: Session): Promise<readonly string[]> {
  mustBeReady(session.summary);
  if (session.summary.second_factor === 'off') throw new Stopped(IS_OFF);
  const { desk } = await signIn(session, 'second-factor');
  const { app, passkeys, recovery_left } = await factorsAt(desk);
  const width = Math.max(...passkeys.map(({ name }) => name.length), 0);
  return [
    '',
    `App              ${app ? 'yes' : 'no'}`,
    ...(passkeys.length === 0 ? ['Passkeys         none'] : passkeys.map(({ name, added }, at) => `${(at === 0 ? 'Passkeys' : '').padEnd(17)}${name.padEnd(width)}  added ${localTime(added)}`)),
    `Recovery codes   ${recovery_left} left`,
    '',
  ];
}

const NOT_ADDED: Readonly<Record<string, string>> = {
  name_taken: `there is a passkey with that name. ${LEFT}`,
  too_many: `there are too many passkeys: remove one first. ${LEFT}`,
  no_factor: IS_OFF,
  not_usable: `the browser gave no passkey that can be used here. ${LEFT}`,
};
const notAdded = (status: string): Stopped => (NOT_ADDED[status] === undefined ? stopped(status) : new Stopped(NOT_ADDED[status]));

/** Always on the page: whoever hands in a passkey has to be the one who typed the password. */
async function add(session: Session, name: string): Promise<string> {
  const { terminal, summary, interruption } = session;
  mustBeReady(summary);
  if (summary.second_factor === 'off') throw new Stopped(IS_OFF);
  if (summary.page !== 'on') throw stopped('no_page');
  terminal.say('A passkey is added in the browser, so you sign in there.');
  const { desk, signed } = await signInOnPage(session, 'passkey');
  sayWhatHappened(terminal, 'passkey', signed);
  if (signed.session === 'open') await confirmStop(session, signed);
  else await answerTo(terminal, `Enter adds the passkey "${name}", Ctrl+C leaves it: `);
  const begun = await desk.ask('passkey', { name });
  if (begun.status !== 'waiting') throw notAdded(begun.status);
  terminal.say('Go back to the page: it makes the passkey now. Ctrl+C stops it.');
  interruption.means('stopped. If the page did not say that the passkey is added, it does not count');
  const { status } = await waitFor(() => desk.ask('passkey_result', {}));
  if (status !== 'done') throw notAdded(status);
  return `The passkey "${name}" is added, and ${LOCKED}.`;
}

async function remove(session: Session, name: string): Promise<string> {
  const { terminal } = session;
  const { desk, signed } = await signIn(session, 'second-factor');
  const { app, passkeys, recovery_left } = await factorsAt(desk);
  if (name === APP ? !app : passkeys.every((passkey) => passkey.name !== name)) throw new Stopped(`there is no ${name === APP ? 'app' : `passkey "${name}"`}. ${LEFT}`);
  await confirmStop(session, signed);
  if (name === APP) terminal.say(`Without the app, a sign-in in the terminal and over SSH takes a recovery code. ${recovery_left} left.`);
  await answerTo(terminal, `Enter removes ${name === APP ? 'the app' : `the passkey "${name}"`}, Ctrl+C leaves it: `);
  const { status } = await desk.ask('remove_factor', { name });
  if (status === 'last') throw new Stopped(`that is the last one, and then the password alone would be enough. If you want that: twarrant second-factor off. ${LEFT}`);
  if (status === 'no_recovery') throw new Stopped(`no recovery codes are left, so a lost passkey would lock you out. Make new ones first: twarrant second-factor new. ${LEFT}`);
  if (status !== 'done') throw stopped(status);
  return `${name === APP ? 'Codes from the app don\'t count any more' : `The passkey "${name}" does not count any more, and you can delete it where you keep it`}. Everything is locked.`;
}

/** Whoever loses a phone may lose the passkeys on it too. */
async function sayWhatGoes(session: Session, desk: FarDesk): Promise<void> {
  const { passkeys } = await factorsAt(desk);
  if (passkeys.length > 0) session.terminal.say(`This also takes away ${counted(passkeys.length, 'passkey')}: ${passkeys.map(({ name }) => name).join(', ')}.`);
}

async function renew(session: Session): Promise<string> {
  const { desk, signed } = await signIn(session, 'second-factor');
  await sayWhatGoes(session, desk);
  await confirmStop(session, signed);
  const begun = await desk.ask('new_factor', {});
  if (begun.status !== 'secret') throw stopped(begun.status);
  await handOver(session.terminal, desk, begun.secret);
  return `The new second factor counts. The old one and its recovery codes don't any more, and ${LOCKED}.`;
}

async function turnOff(session: Session): Promise<string> {
  if (session.summary.second_factor === 'off' && session.summary.sign_in === 'ready') throw new Stopped('it is off already');
  const { desk, signed } = await signIn(session, 'second-factor');
  await sayWhatGoes(session, desk);
  await confirmStop(session, signed);
  session.terminal.say('Without it, whoever knows the password can unlock.');
  if ((await answerTo(session.terminal, 'Type "off" to turn it off: ')).trim() !== 'off') throw new Stopped(LEFT);
  const changed = await desk.ask('factor_off', {});
  if (changed.status !== 'done') throw stopped(changed.status);
  return `The second factor is off, and ${LOCKED}. "twarrant second-factor new" turns it on again.`;
}

const USAGE = 'say what to do: new, off, add <name>, remove <name> or remove app. Without anything it shows what there is';

function taskOf([what, name, ...more]: readonly string[]): (session: Session) => Promise<string | readonly string[]> {
  if (more.length === 0 && name !== undefined && (what === 'add' || what === 'remove')) {
    if (!isPasskeyName(name) && !(what === 'remove' && name === APP)) throw new UsageProblem('a passkey has a name of 1 to 32 characters a-z, 0-9 and -, and not "app"');
    return (session) => (what === 'add' ? add : remove)(session, name);
  }
  if (name !== undefined) throw new UsageProblem(USAGE);
  if (what === undefined) return show;
  if (what === 'new') return renew;
  if (what === 'off') return turnOff;
  throw new UsageProblem(USAGE);
}

/** Public: contracts/v1/service.md. */
export const secondFactor: CliCommand = {
  name: 'second-factor',
  summary: 'show, add, remove or renew what stands beside the password',
  takes: '[new|off|add <name>|remove <name>]',
  options: dataOption,
  run: (call: CommandCall) => withPerson('twarrant second-factor', call, taskOf(call.args)),
};
