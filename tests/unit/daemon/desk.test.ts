/** One connection of the operator, asked in every wrong order. In simulated time, without a pipe. */
import assert from 'node:assert/strict';
import { it } from 'node:test';

import type { JournalEntry } from '../../../src/core/journal/events.ts';
import type { Purpose } from '../../../src/core/operator/desk.ts';
import { Desk } from '../../../src/daemon/desk.ts';
import { demoRunner, demoScripts } from '../../../src/demo/scripts.ts';
import { demoWith, noServers } from './desk-parts.ts';
import { Shelf } from '../scripts/shelf.ts';
import { finished, MINUTE, PASSWORD, ready, signInOf } from '../sign-in/support.ts';

const OVER = { status: 'over' };

async function setUp(keys: string[] = ['claude', 'codex']) {
  const all = await ready();
  const entries: JournalEntry[] = [];
  const journal = { works: true };
  const record = (entry: JournalEntry) => {
    if (!journal.works) throw new Error('full');
    entries.push(entry);
    return 'kept' as const;
  };
  const demo = demoWith({ scripts: () => demoScripts, runner: demoRunner, runtime: all.runtime, journal: { record } });
  const desk = (signIn = all.signIn) => new Desk({ ...noServers(signIn), signIn, environment: demo, page: null, scripts: new Shelf(), keys: () => keys });
  const signsIn = async (at: Desk, purpose: Purpose = 'unlock') => {
    const code = await all.phone.nextCode();
    const answer = await finished(at.sign_in({ purpose, password: PASSWORD, code }), all.runtime);
    assert.equal(answer.status, 'signed_in');
    return answer;
  };
  return { ...all, entries, journal, demo, desk, signsIn, state: () => demo.operator.view().session.state };
}

const everything = { only: null, read_only: false, on: null };
const eight = { minutes: 480, ...everything };

it('without a sign-in it gives nothing away and does nothing', async () => {
  const { desk, state } = await setUp();
  const at = desk();
  assert.deepEqual(await Promise.all([at.offer({ who: 'all', ...eight }), at.open(), at.new_factor(), at.confirm_app({ code: '1' }), at.confirm_recovery({ code: '1' }), at.factor_off(), at.password({ password: PASSWORD })]), Array(7).fill(OVER));
  assert.equal(state(), 'locked');
});

it('a sign-in on one connection is worth nothing on another', async () => {
  const { desk, signsIn, state } = await setUp();
  const [mine, other] = [desk(), desk()];
  await signsIn(mine);
  await mine.offer({ who: 'all', ...eight });
  assert.deepEqual([await other.offer({ who: 'all', ...eight }), await other.open()], [OVER, OVER]);
  assert.deepEqual([mine.isSignedIn, other.isSignedIn, state()], [true, false, 'locked']);
});

it('opens the last offer, once, and nothing without one', async () => {
  const { desk, signsIn, state, entries, runtime } = await setUp();
  const at = desk();
  await signsIn(at);
  assert.deepEqual(await at.open(), OVER, 'nothing was offered');
  await at.offer({ who: 'all', minutes: null, ...everything });
  const offer = await at.offer({ who: ['codex', 'codex'], minutes: 5, ...everything });
  assert.ok(offer.status === 'offer');
  assert.deepEqual([offer.agents, offer.until], [['codex'], new Date(runtime.time + 5 * MINUTE).toISOString()]);
  await runtime.advance(MINUTE);
  assert.deepEqual(await at.open(), { status: 'open', copy: null });
  const opened = entries.at(-1);
  assert.deepEqual(opened?.type === 'session-opened' && [opened.agents, new Date(Number(opened.end)).toISOString(), opened.factor], [['codex'], offer.until, 'code']);
  assert.equal(state(), 'open');
  assert.deepEqual([at.isSignedIn, await at.open()], [false, OVER]);
});

it('an offer that failed, is empty or belongs to an earlier sign-in can\'t be opened', async () => {
  const { desk, signsIn, state } = await setUp();
  const at = desk();
  await signsIn(at);
  await at.offer({ who: 'all', ...eight });
  assert.deepEqual(await at.offer({ who: ['claude', 'nobody'], ...eight }), { status: 'no_key', agents: ['nobody'] });
  assert.deepEqual(await at.open(), OVER);
  const empty = await at.offer({ who: 'last', ...eight });
  assert.deepEqual(empty.status === 'offer' && [empty.agents, empty.fresh], [[], ['claude', 'codex']]);
  assert.deepEqual(await at.open(), OVER);
  await at.offer({ who: 'all', ...eight });
  await signsIn(at);
  assert.deepEqual(await at.open(), OVER);
  assert.equal(state(), 'locked');
});

it('an offer whose end came before Enter opens nothing', async () => {
  const { desk, signsIn, state, runtime } = await setUp();
  const at = desk();
  await signsIn(at);
  await at.offer({ who: 'all', minutes: 1, ...everything });
  await runtime.advance(MINUTE + 1);
  assert.equal(at.isSignedIn, true);
  assert.deepEqual(await at.open(), OVER);
  assert.equal(state(), 'locked');
});

it('a sign-in for a change can\'t open anything, and one for an unlock can\'t change anything', async () => {
  const { desk, signsIn } = await setUp();
  const at = desk();
  for (const purpose of ['password', 'second-factor'] as const) {
    await signsIn(at, purpose);
    assert.deepEqual([await at.offer({ who: 'all', ...eight }), await at.open()], [OVER, OVER], purpose);
  }
  await signsIn(at);
  assert.deepEqual([await at.new_factor(), await at.factor_off(), await at.password({ password: PASSWORD })], [OVER, OVER, OVER]);
});

it('all that opens is shown, up to a hundred; of the rest twenty of each kind and how many more', async () => {
  const names = Array.from({ length: 101 }, (_, at) => `agent-${at}`);
  const { desk, signsIn } = await setUp(names);
  const at = desk();
  await signsIn(at);
  assert.deepEqual(await at.offer({ who: 'all', ...eight }), { status: 'too_many_agents' });
  const offer = await at.offer({ who: names.slice(0, 60), ...eight });
  assert.deepEqual(offer.status === 'offer' && [offer.agents.length, offer.added.length, offer.closed.length, offer.fresh.length, offer.more], [60, 60, 0, 20, 21]);
  await at.open();
  await signsIn(at);
  const next = await at.offer({ who: ['agent-0', 'agent-100'], ...eight });
  assert.deepEqual(next.status === 'offer' && [next.added, next.closed.length, next.fresh.length, next.more], [['agent-100'], 20, 20, 59]);
});

it('what can\'t be recorded opens nothing and ends the sign-in', async () => {
  const { desk, signsIn, journal, state } = await setUp();
  const at = desk();
  await signsIn(at);
  await at.offer({ who: 'all', ...eight });
  journal.works = false;
  assert.deepEqual(await at.open(), { status: 'not_recorded' });
  journal.works = true;
  assert.deepEqual([at.isSignedIn, state()], [false, 'locked']);
});

it('one attempt at a time on a connection, and another after it', async () => {
  const { desk, phone, runtime, signsIn } = await setUp();
  const at = desk();
  const input = { purpose: 'unlock', password: PASSWORD, code: await phone.nextCode() } as const;
  const first = at.sign_in(input);
  await assert.rejects(at.sign_in(input));
  assert.equal((await finished(first, runtime)).status, 'signed_in');
  await signsIn(at);
});

it('nobody is signed in on a connection that has closed, also when it closed during the check', async () => {
  const { desk, phone, runtime, signsIn } = await setUp();
  const [gone, going] = [desk(), desk()];
  await signsIn(gone);
  gone.closed();
  assert.equal(gone.isSignedIn, false);
  const attempt = going.sign_in({ purpose: 'unlock', password: PASSWORD, code: await phone.nextCode() });
  going.closed();
  assert.equal((await finished(attempt, runtime)).status, 'interrupted');
  assert.equal(going.isSignedIn, false);
});

it('a setup says why it can\'t begin', async () => {
  const { desk, disk, runtime } = await setUp();
  assert.deepEqual(await desk().set_up({ password: PASSWORD }), { status: 'exists' });
  disk.bytes = Buffer.from('half');
  assert.deepEqual(await desk(signInOf(disk, runtime).signIn).set_up({ password: PASSWORD }), { status: 'damaged' });
  disk.bytes = null;
  assert.deepEqual(await desk(signInOf(disk, runtime).signIn).set_up({ password: 'too short' }), { status: 'bad_password' });
});

it('a change that can\'t be written is recorded as such, and locks all the same', async () => {
  const { desk, disk, signsIn, entries, state } = await setUp();
  const at = desk();
  await signsIn(at);
  await at.offer({ who: 'all', ...eight });
  await at.open();
  await signsIn(at, 'password');
  assert.deepEqual(await at.password({ password: 'too short' }), { status: 'bad_password' });
  assert.equal(state(), 'open');
  disk.works = false;
  assert.deepEqual(await at.password({ password: 'a password that is new' }), { status: 'not_saved' });
  assert.equal(state(), 'locked');
  assert.deepEqual(entries.flatMap((entry) => (entry.type === 'sign-in-changed' ? [entry.what] : [])), ['password', 'not-saved']);
});
