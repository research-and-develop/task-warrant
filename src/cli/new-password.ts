import { MAX_PASSWORD, MIN_PASSWORD } from '../core/operator/desk.ts';
import { answerTo, QUESTIONS, tooOften } from './person.ts';
import type { Terminal } from './terminal.ts';

/** Asks until there is one that is long enough, and typed the same way twice. */
export async function newPassword(terminal: Terminal): Promise<string> {
  terminal.say(`Choose a password of at least ${MIN_PASSWORD} characters. Four or five random words are good, or let a password manager make one. Nobody can recover it, and without it the secrets of your servers are lost too: keep the originals in your password manager.`);
  for (let tried = 0; tried < QUESTIONS; tried++) {
    const password = await answerTo(terminal, 'New password: ', 'hidden');
    const { length } = [...password.normalize('NFC')];
    if (length < MIN_PASSWORD) terminal.say(`That has ${length} characters. It needs at least ${MIN_PASSWORD}.`);
    else if (length > MAX_PASSWORD) terminal.say(`That is too long. At most ${MAX_PASSWORD} characters.`);
    else if ((await answerTo(terminal, 'The same again: ', 'hidden')) === password) return password;
    else terminal.say('These two are not the same.');
  }
  throw tooOften();
}
