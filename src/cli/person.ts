/** What all commands share that need a person in front of them: the terminal, one connection for each sign-in, and an end that is always the same. */
import { askSummary, type FarDesk, openDesk, type Summary } from '../link/index.ts';
import type { Copy } from '../core/backup/asked.ts';
import { carryOn } from './backup-folder.ts';
import { systemClock } from './clock.ts';
import type { CliProcess, CommandCall } from './command.ts';
import { EXIT, type ExitCode } from './exit-code.ts';
import { dataFolder } from './options.ts';
import { connectAsOperator, WHY } from './service.ts';
import type { Terminal } from './terminal.ts';

/** Ends the command with this line. Nothing was changed unless it says so. */
export class Stopped extends Error {}

export const LEFT = 'nothing was opened or changed';
const OVER = `the sign-in is over: somebody locked or signed in meanwhile, or it took too long. ${LEFT}`;
const NO_TERMINAL =
  'this asks for a password, so it needs a terminal, for its input and its output. Over SSH: ssh -t. In an old Git Bash: put "winpty" in front, and ".cmd" after twarrant';
const DAMAGED =
  'the sign-in is damaged. To begin again, stop twarrantd, delete the file "sign-in" in its folder, start it and run "twarrant setup". Your servers and secrets come back only from a backup: twarrant restore <folder>';

export const NO_PAGE = `the service has no page. Where twarrantd was started, it says why. ${LEFT}`;

/** What may go wrong after a sign-in, for every call. */
const PROBLEMS: Readonly<Record<string, string>> = {
  over: OVER,
  no_answer: `the service gave no answer. "twarrant status" says how it stands`,
  too_many: `the service has too much to do. Try again. ${LEFT}`,
  not_recorded: 'the audit log could not be written, so nothing was opened or changed, and everything is locked',
  not_saved: 'the file of the sign-in could not be written. Is the disk full, or does another program have it open? The sign-in is as it was. If you were changing it, everything is locked now',
  damaged: DAMAGED,
  not_set_up: 'there is no sign-in yet: run "twarrant setup"',
  interrupted: OVER,
  no_page: NO_PAGE,
  vault_damaged: `the file with your servers and secrets is damaged or gone. If you have a backup: twarrant restore <folder>. Otherwise "twarrant servers add" begins a new one, and asks first. ${LEFT}`,
  vault_newer: `a later version of TaskWarrant wrote the file with your servers and secrets. Use that one. ${LEFT}`,
  bad_folder: `the path of that folder is too long, or has characters that can't be kept. ${LEFT}`,
};
export const stopped = (status: string): Stopped => new Stopped(PROBLEMS[status] ?? `unexpected answer: ${status}`);

export interface Session {
  readonly terminal: Terminal;
  readonly summary: Summary;
  /** A new connection. One belongs to one sign-in. */
  desk(): Promise<FarDesk>;
  readonly browser: CliProcess['browser'];
  /** What to say when somebody stops it while nothing is asked. Null: that nobody knows how it stands. */
  readonly interruption: { means(text: string | null): void };
}

/** Runs `talk` with the terminal, and gives the terminal back whatever happens. `talk` returns what to say at the end. */
export async function withPerson(title: string, { io, options, terminal: open, browser }: CommandCall, talk: (session: Session) => Promise<string | readonly string[]>): Promise<ExitCode> {
  const data = dataFolder(options);
  const terminal = open();
  const desks: FarDesk[] = [];
  let isGood = true;
  let last: string | readonly string[] = [];
  let meaning: string | null = null;
  let copy: Copy | null = null;
  const conversation = async (person: Terminal): Promise<string | readonly string[]> => {
    const asked = await askSummary(connectAsOperator(data), systemClock);
    if (!asked.ok) throw new Stopped(WHY[asked.reason]);
    if (asked.answer.sign_in === 'unknown' || asked.answer.page === 'unknown') throw new Stopped('the service is of an older version: start twarrantd again');
    return talk({
      terminal: person,
      summary: asked.answer,
      browser,
      interruption: { means: (text) => { meaning = text; } },
      async desk() {
        const desk = await openDesk(connectAsOperator(data), systemClock);
        if (typeof desk === 'string') throw new Stopped(WHY[desk]);
        desks.push(desk);
        return {
          async ask(name, input) {
            const answer = await desk.ask(name, input);
            // The newest one that this command made, or that an unlock found.
            if ('copy' in answer && answer.copy !== null && answer.status !== 'state') ({ copy } = answer);
            return answer;
          },
          close: desk.close,
        };
      },
    });
  };
  try {
    if (terminal === null) throw new Stopped(NO_TERMINAL);
    // Also while the service is asked, which can take long, and nobody reads what is typed.
    last = await Promise.race([conversation(terminal), terminal.interrupted.then(() => {
      throw new Stopped(meaning ?? 'stopped while the service was at work. "twarrant status" says how it stands');
    })]);
  } catch (error) {
    if (!(error instanceof Stopped)) throw error;
    terminal?.close();
    io.err(`${title}: ${error.message}`);
    isGood = false;
  } finally {
    terminal?.close();
    for (const desk of desks) desk.close();
  }
  if (isGood) for (const line of typeof last === 'string' ? [last] : last) io.out(line);
  // Also when the command stopped later: what was changed before that is changed.
  if (copy !== null) await carryOn(io, data, copy);
  return isGood ? EXIT.ok : EXIT.failed;
}

/** The answer to a question. Ctrl+C ends the command. */
export async function answerTo(terminal: Terminal, question: string, how?: 'hidden'): Promise<string> {
  const answer = await terminal.ask(question, how);
  if (answer === null) throw new Stopped(LEFT);
  return answer;
}

/** For questions that can be asked again: far more than anybody needs, and still an end. */
export const QUESTIONS = 100;
export const tooOften = (): Stopped => new Stopped(`too many tries. ${LEFT}`);
