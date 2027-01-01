/** One connection of the operator that leaves the sign-in to the page. In simulated time, without a pipe and without a browser. */
import assert from 'node:assert/strict';
import { it } from 'node:test';

import type { JournalEntry } from '../../../src/core/journal/events.ts';
import type { PagePurpose } from '../../../src/core/operator/desk.ts';
import { Desk } from '../../../src/daemon/desk.ts';
import { EVERYTHING } from '../../../src/environment/index.ts';
import { demoRunner, demoScripts } from '../../../src/demo/scripts.ts';
import { Authenticator } from '../sign-in/authenticator.ts';
import { atPage } from '../sign-in/page.support.ts';
import { demoWith, noServers } from './desk-parts.ts';
import { Shelf } from '../scripts/shelf.ts';
import { finished, PASSWORD } from '../sign-in/support.ts';

const OVER = { status: 'over' };

async function setUp() {
  const all = await atPage();
  const entries: JournalEntry[] = [];
  const demo = demoWith({ scripts: () => demoScripts, runner: demoRunner, runtime: all.runtime, journal: { record: (entry) => { entries.push(entry); return 'kept'; } } });
  const site = { address: 'http://localhost:27613', signIn: all.page, label: (name: string) => `here (${name})` };
  const desk = (page: typeof site | null = site) => new Desk({ ...noServers(all.signIn), signIn: all.signIn, environment: demo, page, scripts: new Shelf(), keys: () => ['claude'] });
  const begins = async (at: Desk, purpose: PagePurpose = 'unlock') => {
    const begun = await at.page({ purpose });
    if (begun.status !== 'page') assert.fail(begun.status);
    const [address, key = ''] = begun.address.split('/#');
    assert.equal(address, site.address);
    all.began(begun.words);
    return { key, words: begun.words };
  };
  /** Through the page, with a code. */
  const signsIn = async (at: Desk, purpose: PagePurpose = 'unlock') => {
    const { ticket } = all.open((await begins(at, purpose)).key);
    assert.deepEqual(await all.answer(ticket, await all.phone.nextCode()), { status: 'signed_in' });
    return ticket;
  };
  const changes = () => entries.flatMap((entry) => (entry.type === 'sign-in-changed' ? [entry.what] : []));
  return { ...all, desk, begins, signsIn, changes, demo, state: () => demo.operator.view().session.state };
}

it('a sign-in on the page opens what was offered in the terminal, and nothing before that', async () => {
  const { desk, signsIn, state } = await setUp();
  const at = desk();
  assert.deepEqual(await at.page_result(), OVER, 'nothing was begun');
  await signsIn(at);
  assert.deepEqual([at.isSignedIn, state()], [true, 'locked']);
  const answer = await at.page_result();
  assert.deepEqual(answer.status === 'signed_in' && [answer.factor, answer.session], ['code', 'locked']);
  await at.offer({ who: 'all', minutes: 5, only: null, read_only: false, on: null });
  assert.deepEqual([await at.open(), state()], [{ status: 'open', copy: null }, 'open']);
});

it('counts as signed in while somebody is at the page, and no longer', async () => {
  const { desk, begins } = await setUp();
  const [at, other] = [desk(), desk()];
  await begins(at);
  assert.equal(at.isSignedIn, true);
  await begins(other);
  assert.deepEqual([at.isSignedIn, other.isSignedIn, await at.page_result()], [false, true, { status: 'replaced' }]);
});

it('is worth nothing on another connection, nor once its own has closed', async () => {
  const { desk, begins, signsIn, page, open, phone, runtime, signIn } = await setUp();
  const [at, other] = [desk(), desk()];
  await signsIn(at);
  assert.deepEqual([await other.offer({ who: 'all', minutes: 5, only: null, read_only: false, on: null }), await other.page_result()], [OVER, OVER]);
  const going = desk();
  const { ticket } = open((await begins(going)).key);
  const answered = page.answer(ticket, PASSWORD, await phone.nextCode(), '');
  going.closed();
  assert.deepEqual([await finished(answered, runtime), going.isSignedIn], [OVER, false]);
  assert.deepEqual(await going.page({ purpose: 'unlock' }), { status: 'no_page' });
  assert.equal(signIn.state.is, 'ready');
});

it('says when there is no page', async () => {
  const { desk } = await setUp();
  assert.deepEqual(await desk(null).page({ purpose: 'unlock' }), { status: 'no_page' });
});

it('adds a passkey only after a sign-in on the page for it, and says how that went', async () => {
  const { desk, signsIn, page, changes, demo, state, runtime, phone } = await setUp();
  const at = desk();
  demo.operator.open('never', demo.warrantsFor(['claude'], 'never', EVERYTHING), 'code');
  const typed = await finished(at.sign_in({ purpose: 'second-factor', password: PASSWORD, code: await phone.nextCode() }), runtime);
  assert.equal(typed.status, 'signed_in');
  assert.deepEqual([await at.passkey({ name: 'laptop' }), await at.passkey_result()], [OVER, OVER], 'whoever signs in in the terminal has no page that could make one');
  const ticket = await signsIn(at, 'passkey');
  assert.deepEqual([await at.passkey({ name: 'A b' }), await at.passkey({ name: 'app' })], Array(2).fill({ status: 'bad_name' }));
  assert.deepEqual([await at.passkey({ name: 'laptop' }), await at.passkey({ name: 'laptop' })], [{ status: 'waiting' }, OVER], 'one for each sign-in');
  const making = await page.next(ticket);
  assert.ok(making.status === 'make' && making.name === 'here (laptop)');
  assert.deepEqual([changes(), state()], [[], 'open'], 'nothing is changed before it has shown that it works');
  const key = new Authenticator();
  const made = await page.made(ticket, key.make(making.challenge));
  assert.ok(made.status === 'use');
  await page.used(ticket, key.use(made.challenge));
  assert.deepEqual([await at.passkey_result(), changes(), state()], [{ status: 'done' }, ['passkey-added'], 'locked']);
  await signsIn(at, 'passkey');
  assert.deepEqual(await at.passkey({ name: 'laptop' }), { status: 'name_taken' });
});

it('writes down that it was not kept, also when nobody waits for that any more', async () => {
  const { desk, signsIn, page, changes, disk } = await setUp();
  const at = desk();
  const ticket = await signsIn(at, 'passkey');
  await at.passkey({ name: 'laptop' });
  const making = await page.next(ticket);
  assert.ok(making.status === 'make');
  const key = new Authenticator();
  const made = await page.made(ticket, key.make(making.challenge));
  assert.ok(made.status === 'use');
  disk.works = false;
  disk.during = () => { at.closed(); };
  assert.deepEqual([await page.used(ticket, key.use(made.challenge)), changes()], [{ status: 'not_saved' }, ['passkey-added', 'not-saved']]);
  assert.deepEqual([await at.passkey_result(), changes().length], [{ status: 'not_saved' }, 2], 'once');
});

it('shows the factors and removes one, each only after a sign-in for that', async () => {
  const { desk, signsIn, add, changes } = await setUp();
  const at = desk();
  await add('laptop');
  assert.deepEqual([await at.factors(), await at.remove_factor({ name: 'laptop' })], [OVER, OVER]);
  await signsIn(at);
  assert.deepEqual([await at.factors(), await at.remove_factor({ name: 'laptop' })], [OVER, OVER]);
  await signsIn(at, 'second-factor');
  const factors = await at.factors();
  assert.deepEqual(factors.status === 'factors' && [factors.app, factors.passkeys.map(({ name }) => name), factors.recovery_left], [true, ['laptop'], 8]);
  assert.deepEqual([await at.remove_factor({ name: 'phone' }), changes()], [{ status: 'unknown' }, []]);
  assert.deepEqual(await at.remove_factor({ name: 'app' }), { status: 'done' });
  assert.deepEqual(changes(), ['app-removed']);
});
