/** The sign-in as a person sees it: the password and the code here, or all of it on the page. */
import type { PagePurpose, Purpose, SignedIn } from '../core/operator/desk.ts';
import type { FarDesk, Summary } from '../link/index.ts';
import { counted } from './count-text.ts';
import { signInOnPage } from './on-page.ts';
import { answerTo, LEFT, type Session, Stopped, stopped } from './person.ts';
import type { Terminal } from './terminal.ts';
import { localTime } from './time-text.ts';

const TRIES = 3;
const WAY_BACK = 'If it is lost for good and you have a backup: stop twarrantd, rename its folder, start it, and run "twarrant setup" and "twarrant restore <folder>"';

export function mustBeReady({ sign_in }: Summary): void {
  if (sign_in !== 'ready') throw stopped(sign_in === 'damaged' ? 'damaged' : 'not_set_up');
}

/** Asks for the password and the code until they are right, or leaves that to the page. */
export async function signIn(session: Session, purpose: Purpose): Promise<{ readonly desk: FarDesk; readonly signed: SignedIn }> {
  const { terminal, summary, desk } = session;
  mustBeReady(summary);
  const [hasPage, needsCode] = [summary.page === 'on', summary.second_factor === 'on'];
  if (needsCode && summary.app === 'off') terminal.say(`Without an app, a sign-in here takes a recovery code. Your passkey works on the page${hasPage ? ': Enter alone opens it' : ', which this service does not have now'}.`);
  for (let tried = 1; tried <= TRIES; tried++) {
    const password = await answerTo(terminal, hasPage ? 'Password, or Enter for the page in your browser: ' : 'Password: ', 'hidden');
    if (password === '' && hasPage) {
      const onPage = await signInOnPage(session, purpose);
      sayWhatHappened(terminal, purpose, onPage.signed);
      return onPage;
    }
    const code = needsCode ? await answerTo(terminal, summary.app === 'on' ? 'Code from your app, or a recovery code: ' : 'Recovery code: ', 'hidden') : '';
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
  throw new Stopped(`the password or the code was wrong three times, and ${LEFT}. ${WAY_BACK}`);
}

const leftText = (left: number): string =>
  left === 0 ? 'None is left. While you can still sign in, make new ones: twarrant second-factor new' : `${counted(left, 'code')} left.${left < 3 ? ' Make new ones: twarrant second-factor new' : ''}`;

export function sayWhatHappened(terminal: Terminal, purpose: PagePurpose, { wrong_passwords, wrong_codes, wrong_passkeys, factor, recovery_left }: SignedIn): void {
  if (wrong_passwords > 0) terminal.say(`Since the last sign-in: ${counted(wrong_passwords, 'attempt')} with a wrong password.`);
  if (wrong_codes > 0) terminal.say(`Since the last sign-in: ${counted(wrong_codes, 'attempt')} with a wrong code and the RIGHT PASSWORD. If that was not you, run "twarrant password".`);
  if (wrong_passkeys > 0) terminal.say(`Since the last sign-in: ${counted(wrong_passkeys, 'attempt')} with a wrong passkey and the RIGHT PASSWORD. If that was not you, run "twarrant password".`);
  if (factor === 'recovery_code') terminal.say(`${purpose === 'unlock' ? 'That recovery code is used up now' : 'That recovery code is used up once the change is done'}. ${leftText(recovery_left)}`);
}

/** A change takes back what is open. Whoever has long jobs running can still leave. */
export async function confirmStop({ terminal }: Session, { session, running }: SignedIn): Promise<void> {
  if (session === 'locked') return;
  await answerTo(terminal, `Agents can work now. This change locks${running === 0 ? '' : ` and STOPS ${counted(running, 'job')}`}. Enter goes on, Ctrl+C leaves it: `);
}
