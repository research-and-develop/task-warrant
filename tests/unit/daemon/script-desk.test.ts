/** Trusting scripts, asked in every wrong order. In simulated time, without a pipe and without a folder. */
import assert from 'node:assert/strict';
import { it } from 'node:test';

import type { JournalEntry } from '../../../src/core/journal/events.ts';
import type { PagePurpose } from '../../../src/core/operator/desk.ts';
import { Desk } from '../../../src/daemon/desk.ts';
import { tidy } from '../../../src/daemon/script-desk.ts';
import { createDemo } from '../../../src/demo/index.ts';
import { copyOf, trustedIn } from '../../../src/scripts/index.ts';
import type { SignIn } from '../../../src/sign-in/index.ts';
import { scriptText } from '../core/scripts/support.ts';
import { Shelf } from '../scripts/shelf.ts';
import { finished, granted, PASSWORD, ready, yes } from '../sign-in/support.ts';

const OVER = { status: 'over' };
const [TAKEN, DONE] = [{ status: 'taken' }, { status: 'done' }];
const given = (name: string, was: string | null = null, body = 'df -h') => ({ anew: false, was, text: scriptText({ name, body }), files: [] });

async function setUp() {
  const all = await ready();
  const [entries, shelf, journal] = [[] as JournalEntry[], new Shelf(), { works: true }];
  const demo = createDemo(all.runtime, { record: (entry) => {
    if (!journal.works) throw new Error('full');
    entries.push(entry);
    return 'kept';
  } });
  const desk = (signIn = all.signIn) => new Desk({ signIn, demo, page: null, scripts: shelf, keys: () => ['claude'] });
  const signsIn = async (purpose: Exclude<PagePurpose, 'passkey'> = 'trust', at = desk()) => {
    assert.equal((await finished(at.sign_in({ purpose, password: PASSWORD, code: await all.phone.nextCode() }), all.runtime)).status, 'signed_in');
    return at;
  };
  const trusted = (signIn: SignIn = all.signIn) => (signIn.state.scripts === null ? [] : (trustedIn(shelf, signIn.state.scripts) ?? assert.fail('damaged')));
  const trusts = async (...scripts: ReturnType<typeof given>[]) => {
    const at = await signsIn();
    for (const script of scripts) assert.deepEqual(await at.script(script), TAKEN);
    assert.deepEqual(await at.trust(), DONE);
  };
  const told = () => entries.flatMap((entry) => (entry.type === 'scripts-changed' ? [`${entry.what} ${entry.scripts.map(({ name }) => name).join(' ')}`] : []));
  return { ...all, shelf, journal, demo, desk, signsIn, trusted, trusts, told, names: (signIn?: SignIn) => trusted(signIn).map(({ name }) => name) };
}

it('takes a sign-in for exactly this', async () => {
  const { desk, signsIn, names, shelf } = await setUp();
  for (const at of [desk(), await signsIn('unlock'), await signsIn('password'), await signsIn('second-factor')]) {
    assert.deepEqual([await at.script(given('a')), await at.trust(), await at.untrust({ names: ['a'] })], [OVER, OVER, OVER]);
  }
  const mine = await signsIn();
  assert.deepEqual([await mine.script(given('a')), await desk().trust()], [TAKEN, OVER], 'another connection has nothing of it');
  assert.deepEqual([names(), shelf.files.size], [[], 0]);
});

it('trusts all that were handed in, at once, and writes it down', async () => {
  const { signsIn, names, trusts, told, shelf, trusted, demo } = await setUp();
  await trusts(given('b'), given('a'));
  assert.deepEqual([names(), told(), shelf.pointed === null], [['a', 'b'], ['trusted b a'], false]);
  assert.equal(copyOf(shelf, trusted()[0]?.checksum ?? '')?.header.name, 'a');
  assert.deepEqual(await (await signsIn()).trust(), { status: 'nothing' });
  assert.equal(demo.operator.view().session.state, 'locked');
});

it('doesn\'t lock whoever works', async () => {
  const { demo, trusts } = await setUp();
  demo.operator.open('never', demo.warrantsFor(['claude'], 'never'), 'code');
  await trusts(given('a'));
  assert.equal(demo.operator.view().session.state, 'open');
});

it('a new version takes the place of the one that it was compared with, and of no other', async () => {
  const { signsIn, trusts, trusted, shelf } = await setUp();
  await trusts(given('a'), given('b'));
  const first = trusted()[0]?.checksum ?? '';
  const at = await signsIn();
  for (const was of [null, trusted()[1]?.checksum ?? '', 'f'.repeat(64)]) assert.deepEqual(await at.script(given('a', was, 'new')), { status: 'other_version' });
  assert.deepEqual(await at.script(given('c', first)), { status: 'other_version' }, 'there is none of it');
  assert.deepEqual([await at.script(given('a', first, 'new')), await at.script(given('a', first, 'newer')), await at.trust()], [TAKEN, { status: 'other_version' }, DONE]);
  assert.equal(copyOf(shelf, trusted()[0]?.checksum ?? '')?.text.includes('new\n'), true);
  assert.deepEqual([trusted().length, shelf.files.has(first), shelf.files.size], [2, false, 3], 'the old copy is gone');
});

it('reads a script itself', async () => {
  const { signsIn, names } = await setUp();
  const at = await signsIn();
  for (const text of ['', 'echo', scriptText({ name: 'A B' }), scriptText({ body: '\u{1b}' }), scriptText({ more: ['# file: a'] })]) assert.deepEqual(await at.script({ anew: false, was: null, text, files: [] }), { status: 'bad_script' });
  assert.deepEqual([await at.trust(), names()], [{ status: 'nothing' }, []]);
});

it('takes trust away, by the exact names', async () => {
  const { signsIn, trusts, names, told } = await setUp();
  await trusts(given('a'), given('b'));
  const at = await signsIn();
  for (const wrong of [[], ['c'], ['a', 'c']]) assert.deepEqual(await at.untrust({ names: wrong }), { status: 'unknown' });
  assert.deepEqual([await at.untrust({ names: ['a', 'a'] }), names()], [DONE, ['b']]);
  assert.deepEqual([await at.untrust({ names: ['b'] }), told()], [OVER, ['trusted a b', 'untrusted a']], 'one change for each sign-in');
});

it('a lock in between leaves everything as it was', async () => {
  const { signsIn, signIn, names, runtime, shelf } = await setUp();
  const at = await signsIn();
  await at.script(given('a'));
  signIn.interrupt();
  assert.deepEqual([await at.trust(), await at.script(given('b'))], [OVER, OVER]);
  const late = await signsIn();
  await late.script(given('a'));
  const trusting = late.trust();
  signIn.interrupt();
  assert.deepEqual([await finished(trusting, runtime), names(), shelf.pointed], [OVER, [], null]);
});

it('what can\'t be written down or kept is not trusted', async () => {
  const { signsIn, journal, disk, shelf, names, told, trusts, again } = await setUp();
  await trusts(given('old'));
  journal.works = false;
  const one = await signsIn();
  await one.script(given('a'));
  assert.deepEqual([await one.trust(), names()], [{ status: 'not_recorded' }, ['old']]);
  journal.works = true;
  const two = await signsIn();
  await two.script(given('a'));
  disk.works = false;
  assert.deepEqual([await two.trust(), names(), told()], [{ status: 'not_saved' }, ['old'], ['trusted old', 'trusted a', 'not-saved a']]);
  disk.works = true;
  const three = await signsIn();
  await three.script(given('a'));
  shelf.worksFor = 1;
  assert.deepEqual([await three.trust(), names(), names(again().signIn)], [{ status: 'not_saved' }, ['old'], ['old']], 'also after a restart');
});

it('stays through a new password, a lock and a restart', async () => {
  const { trusts, attempt, phone, signIn, names, again } = await setUp();
  await trusts(given('a'));
  assert.equal(await signIn.changePassword(granted(await attempt(await phone.nextCode(), { purpose: 'password' })), 'another long password', yes), 'done');
  signIn.interrupt();
  assert.deepEqual([names(), names(again().signIn)], [['a'], ['a']]);
});

it('a start removes what nothing points to, and leaves a damaged list for whoever looks', async () => {
  const { trusts, signIn, shelf, trusted } = await setUp();
  await trusts(given('a'));
  const [listed, copy] = [signIn.state.scripts ?? '', trusted()[0]?.checksum ?? ''];
  shelf.files.set('0'.repeat(64), new Uint8Array(3));
  shelf.pointed = 'f'.repeat(64);
  await tidy(shelf, signIn.state);
  assert.deepEqual([[...shelf.files.keys()].sort(), shelf.pointed], [[listed, copy].sort(), listed], 'a hint that a crash or somebody else left is put right');
  await tidy(shelf, { ...signIn.state, is: 'damaged', scripts: null });
  assert.equal(shelf.files.size, 2);
  shelf.files.set(listed, new Uint8Array(3));
  shelf.pointed = null;
  await tidy(shelf, signIn.state);
  assert.deepEqual([shelf.files.size, shelf.pointed], [2, listed], 'so the command can see that it is damaged');
  await tidy(shelf, { is: 'none', app: false, passkeys: [], scripts: null });
  assert.deepEqual([shelf.files.size, shelf.pointed], [0, null], 'a sign-in that was made anew trusts nothing');
});

it('a damaged list trusts nothing, and is replaced only by whoever knows that', async () => {
  const { trusts, signIn, signsIn, shelf, names } = await setUp();
  await trusts(given('a'), given('b'));
  const listed = signIn.state.scripts ?? '';
  const bytes = shelf.read(listed) ?? assert.fail('none');
  shelf.files.delete(listed);
  const at = await signsIn();
  assert.deepEqual([await at.script(given('c')), await at.trust()], [{ status: 'list_damaged' }, { status: 'nothing' }]);
  shelf.files.set(listed, bytes);
  assert.deepEqual(names(), ['a', 'b'], 'one that could not be read for a moment has lost nothing');
  shelf.files.delete(listed);
  const next = await signsIn();
  assert.deepEqual([await next.script({ ...given('c'), anew: true }), await next.trust(), names()], [TAKEN, DONE, ['c']]);
});

it('takes fifty at a time, and five hundred in all', async () => {
  const { signsIn, trusts, trusted } = await setUp();
  for (let round = 0; round < 10; round++) {
    const names = Array.from({ length: 50 }, (_, at) => `s-${round}-${at}`);
    if (round < 9) await trusts(...names.map((name) => given(name)));
    else {
      const at = await signsIn();
      for (const name of names) assert.deepEqual(await at.script(given(name)), TAKEN);
      assert.deepEqual([await at.script(given('one-more')), await at.trust()], [{ status: 'too_many' }, DONE]);
    }
  }
  const at = await signsIn();
  assert.deepEqual([trusted().length, await at.script(given('one-more'))], [500, { status: 'too_many' }]);
  const first = trusted()[0] ?? assert.fail('none');
  assert.deepEqual([await at.script(given(first.name, first.checksum, 'new')), await at.trust(), trusted().length], [TAKEN, DONE, 500], 'a new version needs no room');
});
