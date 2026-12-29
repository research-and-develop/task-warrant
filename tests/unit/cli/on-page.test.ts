/** What the terminal shows while somebody signs in on the page. The service's answers are written down here. */
import assert from 'node:assert/strict';
import { it } from 'node:test';

import { signInOnPage } from '../../../src/cli/on-page.ts';
import { type Session, Stopped } from '../../../src/cli/person.ts';
import { scriptedPerson } from './scripted-person.ts';

const SIGNED = { status: 'signed_in', factor: 'code', recovery_left: 8, wrong_passwords: 0, wrong_codes: 0, wrong_passkeys: 0, session: 'locked', running: 0 };
const ADDRESS = 'http://localhost:27613';

/** One list of answers to `page_result` for each number that the service gives. */
function talk(results: readonly (readonly object[])[], { opens = true, address = ADDRESS, first = {} } = {}) {
  const person = scriptedPerson([]);
  const opened: string[] = [];
  const meanings: (string | null)[] = [];
  let numbers = 0;
  const left = results.map((list) => [...list]);
  const ask = async (call: string) => {
    if (call === 'page') {
      numbers += 1;
      return { status: 'page', address, number: String(40 + numbers), ...first };
    }
    return left[numbers - 1]?.shift() ?? assert.fail('asked too often');
  };
  const session = {
    terminal: person.open(), summary: {}, browser: async (at: string) => { opened.push(at); return opens; },
    interruption: { means: (text: string | null) => void meanings.push(text) }, desk: async () => ({ ask, close: () => {} }),
  } as unknown as Session;
  return { seen: person.seen, opened, meanings, done: signInOnPage(session, 'unlock') };
}

it('shows address and number, opens the browser once, and waits as long as it takes', async () => {
  const waiting = { status: 'waiting' };
  const { seen, opened, meanings, done } = talk([[waiting, { status: 'wrong_number' }], [waiting, waiting, SIGNED]]);
  assert.deepEqual((await done).signed, SIGNED);
  assert.deepEqual(opened, [ADDRESS]);
  assert.deepEqual(seen.filter((line) => /^Number/.test(line)), ['Number   41', 'Number   42']);
  assert.match(seen.join('\n'), /Type the number there/);
  assert.match(seen.join('\n'), /Another number was typed there/);
  assert.match(String(meanings[0]), /nothing was opened or changed/, 'Ctrl+C while it waits');
  assert.equal(meanings.at(-1), null);
});

it('says what to do when no browser was started', async () => {
  const { seen, done } = talk([[SIGNED]], { opens: false });
  await done;
  assert.match(seen.join('\n'), /Open it in the browser of this computer/);
});

it('gives up after three numbers', async () => {
  const wrong = [{ status: 'wrong_number' }];
  await assert.rejects(talk([wrong, wrong, wrong]).done, (error: Error) => error instanceof Stopped && /three times/.test(error.message));
});

it('says why it is over, and that nothing was changed', async () => {
  for (const [status, why] of [['replaced', /another sign-in/], ['too_late', /in time/], ['wrong', /wrong three times/], ['interrupted', /somebody locked/], ['over', /over/]] as const) {
    await assert.rejects(talk([[{ status }]]).done, (error: Error) => error instanceof Stopped && why.test(error.message) && /nothing was opened or changed/.test(error.message), status);
  }
  for (const [status, why] of [['no_page', /no page/], ['damaged', /damaged/], ['not_set_up', /twarrant setup/], ['no_answer', /no answer/], ['too_many', /too much/]] as const) {
    await assert.rejects(talk([], { first: { status } }).done, (error: Error) => error instanceof Stopped && why.test(error.message), status);
  }
});
