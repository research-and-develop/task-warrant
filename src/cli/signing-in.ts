/** What all commands share that need a person in front of them: the terminal, the password and the code. */
import type { Purpose, SignedIn } from '../core/operator/desk.ts';
import { askSummary, type FarDesk, openDesk, type Summary } from '../link/index.ts';
import { systemClock } from './clock.ts';
import type { CommandCall } from './command.ts';
import { counted } from './count-text.ts';
import { EXIT, type ExitCode } from './exit-code.ts';
import { dataFolder } from './options.ts';
import { connectAsOperator, WHY } from './service.ts';
import type { Terminal } from './terminal.ts';
import { localTime } from './time-text.ts';

/** Ends the command with this line. Nothing was changed unless it says so. */
export class Stopped extends Error {}

export const LEFT = 'nothing was opened or changed';
const OVER = `the sign-in is over: somebody locked or signed in meanwhile, or it took too long. ${LEFT}`;
const NO_TERMINAL =
  'this asks for a password, so it needs a terminal, for its input and its output. Over SSH: ssh -t. In an old Git Bash: put "winpty" in front, and ".cmd" after twarrant';
const DAMAGED =
  'the sign-in is damaged. To begin again, stop twarrantd, delete the file "sign-in" in its folder, start it and run "twarrant setup"';

/** What may go wrong after a sign-in, for every call. */
const PROBLEMS: Readonly<Record<string, string>> = {
  over: OVER,
  no_answer: `the service gave no answer. "twarrant status" says how it stands`,
  too_many: `the service has too much to do. Try again. ${LEFT}`,
  not_recorded: 'the audit log could not be written, so nothing was opened or changed, and everything is locked',
  not_saved: 'the file of the sign-in could not be written. Is the disk full, or does another program have it open? The sign-in is as it was. If you were changing it, everything is locked now',
  damaged: DAMAGED,
  not_set_up: 'there is no sign-in yet: run "twarrant setup"',
};
export const stopped = (status: string): Stopped => new Stopped(PROBLEMS[status] ?? `unexpected answer: ${status}`);

export interface Session {
  readonly terminal: Terminal;
  readonly summary: Summary;
  /** A new connection. One belongs to one sign-in. */
  desk(): Promise<FarDesk>;
}

/** Runs `talk` with the terminal, and gives the terminal back whatever happens. `talk` returns what to say at the end. */
export async function withPerson(title: string, { io, options, terminal: open }: CommandCall, talk: (session: Session) => Promise<string | readonly string[]>): Promise<ExitCode> {
  const data = dataFolder(options);
  const terminal = open();
  const desks: FarDesk[] = [];
  let last: string | readonly string[] = [];
  const conversation = async (person: Terminal): Promise<string | readonly string[]> => {
    const asked = await askSummary(connectAsOperator(data), systemClock);
    if (!asked.ok) throw new Stopped(WHY[asked.reason]);
    if (asked.answer.sign_in === 'unknown') throw new Stopped('the service is of an older version: start twarrantd again');
    return talk({
      terminal: person,
      summary: asked.answer,
      async desk() {
        const desk = await openDesk(connectAsOperator(data), systemClock);
        if (typeof desk === 'string') throw new Stopped(WHY[desk]);
        desks.push(desk);
        return desk;
      },
    });
  };
  try {
    if (terminal === null) throw new Stopped(NO_TERMINAL);
    // Also while the service is asked, which can take long, and nobody reads what is typed.
    last = await Promise.race([conversation(terminal), terminal.interrupted.then(() => {
      throw new Stopped('stopped while the service was at work. "twarrant status" says how it stands');
    })]);
  } catch (error) {
    if (!(error instanceof Stopped)) throw error;
    terminal?.close();
    io.err(`${title}: ${error.message}`);
    return EXIT.failed;
  } finally {
    terminal?.close();
    for (const desk of desks) desk.close();
  }
  for (const line of typeof last === 'string' ? [last] : last) io.out(line);
  return EXIT.ok;
}

/** The answer to a question. Ctrl+C ends the command. */
export async function answerTo(terminal: Terminal, question: string, how?: 'hidden'): Promise<string> {
  const answer = await terminal.ask(question, how);
  if (answer === null) throw new Stopped(LEFT);
  return answer;
}

const TRIES = 3;
/** For questions that can be asked again: far more than anybody needs, and still an end. */
export const QUESTIONS = 100;
export const tooOften = (): Stopped => new Stopped(`too many tries. ${LEFT}`);

/** Asks for the password and the code until they are right. */
export async function signIn({ terminal, summary, desk }: Session, purpose: Purpose): Promise<{ readonly desk: FarDesk; readonly signed: SignedIn }> {
  if (summary.sign_in !== 'ready') throw stopped(summary.sign_in === 'damaged' ? 'damaged' : 'not_set_up');
  for (let tried = 1; tried <= TRIES; tried++) {
    const password = await answerTo(terminal, 'Password: ', 'hidden');
    const code = summary.second_factor === 'on' ? await answerTo(terminal, 'Code from your app, or a recovery code: ', 'hidden') : '';
    // Only now: a connection that waits while somebody types could be pushed out.
    const asked = await desk();
    const signed = await asked.ask('sign_in', { purpose, password, code });
    if (signed.status === 'signed_in') {
      sayWhatHappened(terminal, purpose, signed);
      return { desk: asked, signed };
    }
    asked.close();
    if (signed.status === 'paused') throw new Stopped(`too many wrong codes: codes from the app count again at ${localTime(signed.until)}. A recovery code works now`);
    if (signed.status === 'interrupted') throw stopped('over');
    if (signed.status !== 'wrong') throw stopped(signed.status);
    if (tried < TRIES) terminal.say('The password or the code is wrong. A code works only once, so wait for the next one. If it keeps happening, compare the clocks of this computer and your phone.');
  }
  throw new Stopped(`the password or the code was wrong three times, and ${LEFT}`);
}

const leftText = (left: number): string =>
  left === 0 ? 'None is left. While you still have the app, make new ones: twarrant second-factor new' : `${counted(left, 'code')} left.${left < 3 ? ' Make new ones: twarrant second-factor new' : ''}`;

function sayWhatHappened(terminal: Terminal, purpose: Purpose, { wrong_passwords, wrong_codes, factor, recovery_left }: SignedIn): void {
  if (wrong_passwords > 0) terminal.say(`Since the last sign-in: ${counted(wrong_passwords, 'attempt')} with a wrong password.`);
  if (wrong_codes > 0) terminal.say(`Since the last sign-in: ${counted(wrong_codes, 'attempt')} with a wrong code and the RIGHT PASSWORD. If that was not you, run "twarrant password".`);
  if (factor === 'recovery_code') terminal.say(`${purpose === 'unlock' ? 'That recovery code is used up now' : 'That recovery code is used up once the change is done'}. ${leftText(recovery_left)}`);
}

/** A change takes back what is open. Whoever has long jobs running can still leave. */
export async function confirmStop({ terminal }: Session, { session, running }: SignedIn): Promise<void> {
  if (session === 'locked') return;
  await answerTo(terminal, `Agents can work now. This change locks${running === 0 ? '' : ` and STOPS ${counted(running, 'running job')}`}. Enter goes on, Ctrl+C leaves it: `);
}
