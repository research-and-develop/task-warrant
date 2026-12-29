/** Runs in the browser. It keeps nothing: the ticket is gone with the page, and the service checks all of it. */

import { made, type NewPasskey, used } from './passkeys.ts';

interface Open {
  readonly ticket: string;
  readonly purpose: string;
  readonly app: boolean;
  readonly factor: boolean;
  ids: readonly string[];
  challenge: string;
}

type Said =
  | ({ readonly status: 'open' } & Open)
  | { readonly status: 'wrong' | 'use'; readonly challenge: string }
  | { readonly status: 'paused'; readonly challenge: string; readonly until: string }
  | ({ readonly status: 'make' } & NewPasskey)
  | { readonly status: 'none' | 'wrong_number' | 'taken' | 'signed_in' | 'over' | 'busy' | 'waiting' | 'done' | 'not_recorded' | 'not_saved' | 'no_answer' };
type Make = Extract<Said, { readonly status: 'make' }>;

/** Far longer than the service waits. */
const MOST_QUESTIONS = 100;

function element<T extends HTMLElement>(id: string, kind: new () => T): T {
  const found = document.getElementById(id);
  if (found instanceof kind) return found;
  throw new Error(`no ${id}`);
}
const [number, password, code] = [element('number', HTMLInputElement), element('password', HTMLInputElement), element('code', HTMLInputElement)];
const [withCode, withPasskey, makeButton] = [element('with-code', HTMLButtonElement), element('with-passkey', HTMLButtonElement), element('make', HTMLButtonElement)];
const [numberForm, signInForm] = [element('number-form', HTMLFormElement), element('sign-in', HTMLFormElement)];
const [about, codeRow, codeLabel, making, makingText, line] = [element('about', HTMLElement), element('code-row', HTMLElement), element('code-label', HTMLElement), element('making', HTMLElement), element('making-text', HTMLElement), element('says', HTMLElement)];

/** So that nobody signs in for something that they didn't begin. */
const ABOUT: Readonly<Record<string, string>> = {
  unlock: 'Sign in to let agents work',
  password: 'Sign in to change the password',
  'second-factor': 'Sign in to see or change the second factor',
  passkey: 'Sign in to add a passkey',
};
const BEFORE = about.textContent;

const page: { open: Open | null; step: (() => Promise<void>) | null } = { open: null, step: null };

function say(text: string, isBad = false): void {
  line.textContent = text;
  line.classList.toggle('bad', isBad);
}

async function ask(path: string, body: object): Promise<Said> {
  try {
    const response = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), cache: 'no-store', redirect: 'error' });
    return response.ok ? await response.json() : { status: 'no_answer' };
  } catch {
    return { status: 'no_answer' };
  }
}

/** Back to the number: a terminal may ask again, and this page can answer it. */
function begin(why: string, isBad = true): void {
  page.open = page.step = null;
  number.value = code.value = '';
  number.disabled = false;
  signInForm.hidden = numberForm.hidden = false;
  making.hidden = withPasskey.hidden = true;
  about.textContent = BEFORE;
  number.focus();
  say(why, isBad);
}

function show({ app, factor, ids, purpose }: Open): void {
  about.textContent = ABOUT[purpose] ?? BEFORE;
  codeRow.hidden = !factor;
  codeLabel.textContent = app ? 'Code' : 'Recovery code';
  withPasskey.hidden = ids.length === 0;
  withPasskey.classList.toggle('second', app);
  (password.value === '' ? password : factor && ids.length === 0 ? code : withCode).focus();
}

const NUMBER: Readonly<Record<string, string>> = {
  wrong_number: 'That was not the number. Look at your terminal again.',
  taken: 'Another page has this sign-in already, or this one before it was loaded again. Go on there, or stop in your terminal with Ctrl+C and begin again.',
};

async function sendNumber(): Promise<void> {
  if (page.open !== null || number.disabled) return;
  number.disabled = true;
  const said = await ask('/number', { number: number.value });
  if (said.status === 'open') {
    page.open = { ...said };
    say('');
    show(page.open);
  } else if (said.status === 'none') begin('No terminal is asking. Begin there, for example with "twarrant unlock".');
  else begin(NUMBER[said.status] ?? 'The service gave no answer. Look at your terminal.');
}

const OVER = 'This sign-in is over. Your terminal says why.';

async function signIn(isPasskey: boolean): Promise<void> {
  const { open } = page;
  if (open === null) {
    say('First the number that your terminal shows.', true);
    number.focus();
    return;
  }
  if (password.value === '') {
    password.focus();
    return;
  }
  if (!isPasskey && open.factor && code.value === '') {
    say(open.app ? 'Now the code from your app.' : 'Now a recovery code.', true);
    code.focus();
    return;
  }
  say(isPasskey ? 'Your browser asks for the passkey …' : 'Checking …');
  const passkey = isPasskey ? await used(open.challenge, open.ids) : null;
  if (isPasskey && passkey === null) {
    say('No passkey was used. Try again, or use a code.', true);
    return;
  }
  const said = await ask('/answer', { ticket: open.ticket, password: password.value, ...(passkey === null ? { code: code.value } : { passkey }) });
  if ('challenge' in said) open.challenge = said.challenge;
  code.value = '';
  if (said.status === 'signed_in') await signedIn(open);
  else if (said.status === 'wrong') {
    say(`The password or the ${isPasskey ? 'passkey' : 'code'} is wrong.${isPasskey ? '' : ' A code works only once, so wait for the next one.'}`, true);
    password.select();
  } else if (said.status === 'paused') say(`Too many wrong codes: codes from the app count again at ${new Date(said.until).toLocaleTimeString()}. ${open.ids.length > 0 ? 'A passkey or a' : 'A'} recovery code works now.`, true);
  else begin(said.status === 'no_answer' ? 'The service gave no answer. Look at your terminal.' : OVER);
}

async function signedIn(open: Open): Promise<void> {
  password.value = '';
  signInForm.hidden = numberForm.hidden = true;
  say('Signed in. Go back to your terminal.');
  // Over at once, unless the terminal wants a new passkey.
  for (let asked = 0; asked < MOST_QUESTIONS; asked++) {
    const said = await ask('/next', { ticket: open.ticket });
    if (said.status === 'make') return makes(open, said);
    if (said.status !== 'waiting') return;
  }
}

function button(text: string, label: string, step: () => Promise<void>): void {
  making.hidden = false;
  makingText.textContent = text;
  makeButton.textContent = label;
  page.step = step;
  say('');
  makeButton.focus();
}

/** Two buttons, one after the other, because a browser wants a click for each. */
function makes({ ticket }: Open, first: Make): void {
  let asked = first;
  button(`This adds the passkey "${first.name}".`, 'Make the passkey', async () => {
    const answer = await made(asked);
    if (answer === null) {
      say('No passkey was made. Try again, or stop in your terminal with Ctrl+C.', true);
      return;
    }
    const said = await ask('/made', { ticket, made: answer });
    if (said.status === 'use') uses(ticket, said.challenge, answer.id);
    else if (said.status === 'wrong') {
      asked = { ...asked, challenge: said.challenge };
      say('This passkey can\'t be used here: it has to ask for a finger, a face or a PIN. Try another one.', true);
    } else over(said);
  });
}

function uses(ticket: string, first: string, id: string): void {
  let challenge = first;
  button('It is made. Use it once now, so that it is certain that it works.', 'Use the passkey', async () => {
    const answer = await used(challenge, [id]);
    if (answer === null) {
      say('The passkey was not used. Try again.', true);
      return;
    }
    const said = await ask('/used', { ticket, used: answer });
    if (said.status === 'wrong') {
      challenge = said.challenge;
      say('That was not right. Try again.', true);
      return;
    }
    if (said.status === 'done') {
      making.hidden = true;
      say('The passkey is added. You can close this page and go back to your terminal.');
    } else over(said);
  });
}

/** Without an answer nobody knows here whether it was kept. */
function over({ status }: Said): void {
  making.hidden = true;
  say(status === 'no_answer' ? 'The service gave no answer. Your terminal says whether the passkey is added.' : `${OVER} The new passkey does not count, so delete it where you keep it.`, true);
}

/** One thing at a time, however often somebody clicks. */
async function busy(run: () => Promise<void>): Promise<void> {
  const buttons = [withCode, withPasskey, makeButton];
  if (buttons.some(({ disabled }) => disabled)) return;
  for (const each of buttons) each.disabled = true;
  try {
    await run();
  } finally {
    for (const each of buttons) each.disabled = false;
    // A button that was disabled has lost the keyboard.
    if (!making.hidden) makeButton.focus();
  }
}

numberForm.addEventListener('submit', (event) => {
  event.preventDefault();
  void sendNumber();
});
number.addEventListener('input', (event) => {
  // Not typed by a person: Bitwarden takes this for the user name (tried on Firefox).
  if (!event.isTrusted) number.value = '';
  if (/^\d{2}$/.test(number.value)) void sendNumber();
});
signInForm.addEventListener('submit', (event) => {
  event.preventDefault();
  // Enter in the password: whoever has a passkey and typed no code means the passkey.
  void busy(() => signIn(code.value === '' && (page.open?.ids.length ?? 0) > 0));
});
withPasskey.addEventListener('click', () => void busy(() => signIn(true)));
makeButton.addEventListener('click', () => void busy(async () => page.step?.()));
