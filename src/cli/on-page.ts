/** A sign-in in the browser, as the terminal sees it: it shows the link and the words to compare or to type, and waits. */
import type { PagePurpose, SignedIn } from '../core/operator/desk.ts';
import type { FarDesk } from '../link/index.ts';
import { LEFT, type Session, Stopped, stopped } from './person.ts';

/** The service waits a while before each answer, and ends it all by itself much earlier. */
const QUESTIONS = 1_000;

/** A page for a change of the sign-in doesn't show the words: then whoever has no terminal that does can't go on. */
const whatToDo = (purpose: PagePurpose): string => (purpose === 'unlock' ? 'Sign in there if it shows the same words.' : 'Type the two words there, and sign in.');

export async function signInOnPage({ terminal, desk: connect, browser, interruption }: Session, purpose: PagePurpose): Promise<{ readonly desk: FarDesk; readonly signed: SignedIn }> {
  const desk = await connect();
  interruption.means(`stopped. ${LEFT}`);
  const begun = await desk.ask('page', { purpose });
  if (begun.status === 'no_answer') throw new Stopped(`the service gave no answer, or it is of an older version: then start twarrantd again. ${LEFT}`);
  if (begun.status !== 'page') throw stopped(begun.status);
  const isOpen = await browser(begun.address);
  terminal.say('');
  terminal.say(`Page     ${begun.address}`);
  terminal.say(`Words    ${begun.words}`);
  terminal.say('');
  terminal.say(`${isOpen ? 'It opens in your browser.' : 'Open it in the browser of this computer.'} ${whatToDo(purpose)}`);
  terminal.say('Ctrl+C stops it.');
  const result = await waitFor(() => desk.ask('page_result', {}));
  if (result.status !== 'signed_in') throw WHY[result.status] === undefined ? stopped(result.status) : new Stopped(`${WHY[result.status]}. ${LEFT}`);
  interruption.means(null);
  return { desk, signed: result };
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
