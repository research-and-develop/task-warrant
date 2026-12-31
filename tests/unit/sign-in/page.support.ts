/** The page's side of a sign-in, without a page. */
import assert from 'node:assert/strict';

import type { PagePurpose } from '../../../src/core/operator/desk.ts';
import { PageSignIn, type SignedInAttempt } from '../../../src/sign-in/index.ts';
import { Authenticator, ORIGIN } from './authenticator.ts';
import { finished, PASSWORD, ready } from './support.ts';

export async function atPage() {
  const all = await ready();
  const { runtime, signIn } = all;
  const clock = { wall: () => runtime.time, elapsed: () => runtime.elapsed(), after: (ms: number, run: () => void) => runtime.after(ms, run) };
  const page = new PageSignIn({ signIn, clock, origin: ORIGIN });
  /** A terminal that asks, and what it was handed. */
  const began = (words: string) => void (terminal.words = words);
  const begin = (purpose: PagePurpose = 'unlock') => {
    const got: SignedInAttempt[] = [];
    const attempt = page.begin({ purpose, signedIn: (signed) => void got.push(signed) });
    began(attempt.words);
    return { attempt, got };
  };
  const open = (key: string) => {
    const opened = page.open(key);
    return opened.status === 'open' ? opened : assert.fail(opened.status);
  };
  /** The words of the terminal that asked last. */
  const terminal = { words: '' };
  const answer = (ticket: string, proof: Parameters<PageSignIn['answer']>[2], password = PASSWORD, words = terminal.words) => finished(page.answer(ticket, password, proof, words), runtime);
  /** From the terminal's question to a passkey that is kept. */
  const add = async (name: string, key = new Authenticator()) => {
    const { attempt } = begin('passkey');
    const { ticket } = open(attempt.key);
    assert.deepEqual(await answer(ticket, await all.phone.nextCode()), { status: 'signed_in' });
    assert.ok(attempt.make({ name, label: `TaskWarrant (${name})`, record: () => true, ended: () => {} }));
    const making = await page.next(ticket);
    assert.ok(making.status === 'make');
    const made = await page.made(ticket, key.make(making.challenge));
    assert.ok(made.status === 'use');
    assert.deepEqual(await page.used(ticket, key.use(made.challenge)), { status: 'done' });
    return key;
  };
  return { ...all, page, begin, began, open, answer, add };
}
