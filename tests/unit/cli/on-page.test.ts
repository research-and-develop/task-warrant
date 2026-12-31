/** What the terminal shows while somebody signs in on the page. The service's answers are written down here. */
import assert from 'node:assert/strict';
import { it } from 'node:test';

import { signInOnPage } from '../../../src/cli/on-page.ts';
import { type Session, Stopped } from '../../../src/cli/person.ts';
import type { PagePurpose } from '../../../src/core/operator/desk.ts';
import { scriptedPerson } from './scripted-person.ts';

const SIGNED = { status: 'signed_in', factor: 'code', recovery_left: 8, wrong_passwords: 0, wrong_codes: 0, wrong_passkeys: 0, session: 'locked', running: 0 };
const ADDRESS = `http://localhost:27613/#${'k'.repeat(22)}`;

/** The answers to `page_result`, one after the other. */
function talk(results: readonly object[], { opens = true, first = {}, purpose = 'unlock' as PagePurpose } = {}) {
  const person = scriptedPerson([]);
  const opened: string[] = [];
  const meanings: (string | null)[] = [];
  const left = [...results];
  const ask = async (call: string) => {
    if (call === 'page') return { status: 'page', address: ADDRESS, words: 'amber river', ...first };
    return left.shift() ?? assert.fail('asked too often');
  };
  const session = {
    terminal: person.open(), summary: {}, browser: async (at: string) => { opened.push(at); return opens; },
    interruption: { means: (text: string | null) => void meanings.push(text) }, desk: async () => ({ ask, close: () => {} }),
  } as unknown as Session;
  return { seen: person.seen, opened, meanings, done: signInOnPage(session, purpose) };
}

it('shows the link and the words, opens the browser, and waits as long as it takes', async () => {
  const waiting = { status: 'waiting' };
  const { seen, opened, meanings, done } = talk([waiting, waiting, SIGNED]);
  assert.deepEqual((await done).signed, SIGNED);
  assert.deepEqual(opened, [ADDRESS]);
  assert.deepEqual(seen.slice(1, 3), [`Page     ${ADDRESS}`, 'Words    amber river']);
  assert.match(seen.join('\n'), /It opens in your browser. Sign in there if it shows the same words/);
  assert.match(String(meanings[0]), /nothing was opened or changed/, 'Ctrl+C while it waits');
  assert.equal(meanings.at(-1), null);
});

it('asks to type the words where the sign-in itself can change', async () => {
  for (const purpose of ['password', 'second-factor', 'passkey'] as const) {
    const { seen, done } = talk([SIGNED], { purpose });
    await done;
    assert.match(seen.join('\n'), /Words    amber river\n\nIt opens in your browser. Type the two words there, and sign in/);
  }
});

it('says what to do when no browser was started', async () => {
  const { seen, done } = talk([SIGNED], { opens: false });
  await done;
  assert.match(seen.join('\n'), /Open it in the browser of this computer/);
});

it('says why it is over, and that nothing was changed', async () => {
  for (const [status, why] of [['replaced', /another sign-in/], ['too_late', /in time/], ['wrong', /wrong three times/], ['interrupted', /somebody locked/], ['over', /over/]] as const) {
    await assert.rejects(talk([{ status }]).done, (error: Error) => error instanceof Stopped && why.test(error.message) && /nothing was opened or changed/.test(error.message), status);
  }
  for (const [status, why] of [['no_page', /no page/], ['damaged', /damaged/], ['not_set_up', /twarrant setup/], ['no_answer', /no answer, or it is of an older version/], ['too_many', /too much/]] as const) {
    await assert.rejects(talk([], { first: { status } }).done, (error: Error) => error instanceof Stopped && why.test(error.message), status);
  }
});
