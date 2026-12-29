/** A sign-in in the browser, as the terminal sees it: it shows the address and the number, and waits. */
import type { PagePurpose, SignedIn } from '../core/operator/desk.ts';
import type { FarDesk } from '../link/index.ts';
import { LEFT, type Session, Stopped, stopped } from './person.ts';

const NUMBERS = 3;
/** The service waits a while before each answer, and ends it all by itself much earlier. */
const QUESTIONS = 1_000;

export async function signInOnPage({ terminal, desk: connect, browser, interruption }: Session, purpose: PagePurpose): Promise<{ readonly desk: FarDesk; readonly signed: SignedIn }> {
  const desk = await connect();
  interruption.means(`stopped. ${LEFT}`);
  for (let given = 1; given <= NUMBERS; given++) {
    const begun = await desk.ask('page', { purpose });
    if (begun.status !== 'page') throw stopped(begun.status);
    terminal.say('');
    // Only once: the page stays open, and takes the next number too.
    const isOpen = given > 1 || (await browser(begun.address));
    terminal.say(`Page     ${begun.address}`);
    terminal.say(`Number   ${begun.number}`);
    terminal.say('');
    terminal.say(isOpen ? 'Type the number there.' : 'Open it in the browser of this computer, and type the number there.');
    terminal.say('Ctrl+C stops it.');
    const result = await waitFor(() => desk.ask('page_result', {}));
    if (result.status === 'signed_in') {
      interruption.means(null);
      return { desk, signed: result };
    }
    if (result.status !== 'wrong_number') throw WHY[result.status] === undefined ? stopped(result.status) : new Stopped(`${WHY[result.status]}. ${LEFT}`);
    terminal.say('Another number was typed there, so this one is over. If that was not you, a program is trying.');
  }
  throw new Stopped(`three times another number. ${LEFT}`);
}

const WHY: Readonly<Record<string, string>> = {
  replaced: 'another sign-in on the page began, and only one can be there at a time. If that was not you, a program is trying',
  too_late: 'nobody signed in on the page in time',
  wrong: 'the password, the code or the passkey was wrong three times',
};

type Waiting = { readonly status: 'waiting' };
const isWaiting = (answer: { readonly status: string }): answer is Waiting => answer.status === 'waiting';

/** Asks again while the answer is only that there is none yet. */
export async function waitFor<A extends { readonly status: string }>(ask: () => Promise<A | Waiting>): Promise<A> {
  for (let asked = 0; asked < QUESTIONS; asked++) {
    const answer = await ask();
    if (!isWaiting(answer)) return answer;
  }
  throw stopped('over');
}
