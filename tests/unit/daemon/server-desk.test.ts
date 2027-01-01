/** Servers and secrets, asked in every wrong order. In simulated time, without a pipe, a folder or a server. */
import assert from 'node:assert/strict';
import { it } from 'node:test';

import type { JournalEntry } from '../../../src/core/journal/events.ts';
import type { PagePurpose } from '../../../src/core/operator/desk.ts';
import type { AskedServer } from '../../../src/core/servers/asked.ts';
import type { Login } from '../../../src/core/servers/login.ts';
import type { ServerLogin } from '../../../src/core/servers/server.ts';
import { Desk } from '../../../src/daemon/desk.ts';
import { resultOf, type Tried } from '../../../src/daemon/login-check.ts';
import { contentIn, tidyVault } from '../../../src/daemon/server-desk.ts';
import { createEnvironment } from '../../../src/environment/index.ts';
import { Vault } from '../../../src/vault/index.ts';
import { trusted } from '../core/scripts/trusted.ts';
import { Shelf } from '../scripts/shelf.ts';
import { ManualRunner } from '../service/fakes.ts';
import { finished, PASSWORD, ready } from '../sign-in/support.ts';

const OVER = { status: 'over' };
const LOGIN: ServerLogin = { user: 'deploy', address: '203.0.113.5', port: 22, identity: `ssh-ed25519 ${'A'.repeat(68)}`, is_old: false };
const SECRET = 'geheim-geheim';
const add = (name: string, login: ServerLogin | null = LOGIN, anew = false): AskedServer => ({ do: 'add', name, login, anew });
const secret = (value: string | null, ...servers: string[]): AskedServer => ({ do: 'secret', name: 'DB_PASSWORD', value, servers });

async function setUp() {
  const all = await ready();
  const [entries, vaultStore, journal, vault, runner] = [[] as JournalEntry[], new Shelf(), { works: true }, new Vault(), new ManualRunner()];
  const record = (entry: JournalEntry) => {
    if (!journal.works) throw new Error('full');
    entries.push(entry);
    return 'kept' as const;
  };
  const scripts = [trusted('backup', { secrets: ['DB_PASSWORD'], login: 'ssh' }), trusted('disk-report')];
  const environment = createEnvironment({ name: 'main', scripts: () => scripts, places: () => vault.places, runner, runtime: all.runtime, journal: { record }, onClosed: () => { vault.close(); } });
  const tried: { readonly target: string; readonly login: Login; readonly signal: AbortSignal }[] = [];
  const answers: { next: (login: Login) => Tried } = { next: () => ({ result: 'ready', said: '' }) };
  const tryLogin = async (target: string, login: Login, signal: AbortSignal) => { tried.push({ target, login, signal }); return answers.next(login); };
  const desk = () => new Desk({ signIn: all.signIn, environment, page: null, scripts: new Shelf(), vaultStore, vault, tryLogin, keys: () => ['claude'], after: (ms, run) => all.runtime.after(ms, run) });
  const signsIn = async (purpose: Exclude<PagePurpose, 'passkey'> = 'servers', at = desk()) => {
    assert.equal((await finished(at.sign_in({ purpose, password: PASSWORD, code: await all.phone.nextCode() }), all.runtime)).status, 'signed_in');
    return at;
  };
  const does = async (asked: AskedServer) => (await signsIn()).server(asked);
  const unlocks = async () => {
    const at = await signsIn('unlock');
    const offer = await at.offer({ who: 'all', minutes: null, only: null, read_only: false, on: null });
    return [offer, await at.open()] as const;
  };
  const told = () => entries.flatMap((entry) => (entry.type === 'servers-changed' ? [`${entry.what} ${entry.servers.join(' ')} ${entry.secret ?? ''}`.trim()] : []));
  const looks = async (name: string) => does({ do: 'look', name });
  return { ...all, entries, vaultStore, journal, vault, runner, environment, tried, answers, desk, signsIn, does, unlocks, told, looks };
}

it('takes a sign-in for exactly this, and one for each change', async () => {
  const { desk, signsIn, does, vaultStore } = await setUp();
  for (const at of [desk(), await signsIn('unlock'), await signsIn('trust'), await signsIn('password')]) {
    for (const asked of [add('web-01'), { do: 'look', name: 'web-01' }, { do: 'try', name: 'web-01' }, secret(SECRET, 'web-01')] as const) assert.deepEqual(await at.server(asked), OVER);
  }
  const mine = await signsIn();
  assert.deepEqual(await desk().server(add('web-01')), OVER, 'another connection has nothing of it');
  assert.equal(vaultStore.files.size, 0);
  assert.equal((await mine.server(add('web-01'))).status, 'done');
  assert.deepEqual([await mine.server(add('web-02')), await mine.server({ do: 'look', name: 'web-01' })], [OVER, OVER]);
  assert.deepEqual([await does(add('web-01')), await does({ do: 'remove', name: 'web-09' })], [{ status: 'exists' }, { status: 'unknown' }]);
});

it('gives the line for the server and what is missing there, and never a private key or a secret', async () => {
  const { does, looks, told, entries, vaultStore } = await setUp();
  const added = await does(add('web-01'));
  assert.ok(added.status === 'done');
  assert.match(added.line ?? '', /^ecdsa-sha2-nistp384 [A-Za-z0-9+/]+={0,2} taskwarrant$/);
  assert.deepEqual(added.missing, ['DB_PASSWORD']);
  assert.deepEqual(await does(add('this-pc', null)), { status: 'done', line: null, missing: [] }, 'nobody can log in there, so it misses nothing');
  assert.deepEqual(await does(secret(SECRET, 'web-01', 'this-pc')), { status: 'done', line: null, missing: [] });
  const seen = await looks('web-01');
  assert.deepEqual(seen, { status: 'server', line: added.line, facts: { name: 'web-01', login: LOGIN, secrets: ['DB_PASSWORD'] } });
  assert.deepEqual(told(), ['added web-01', 'added this-pc', 'secret-set web-01 this-pc DB_PASSWORD']);
  assert.equal(JSON.stringify([entries, seen]).includes(SECRET), false);
  assert.equal(vaultStore.files.size, 1, 'only the one that counts is left');
});

it('changes, removes and takes secrets away, for all that are named or none', async () => {
  const { does, looks, told } = await setUp();
  const added = await does(add('web-01'));
  await does(secret(SECRET, 'web-01'));
  const moved = await does({ do: 'change', name: 'web-01', login: { ...LOGIN, address: 'new.example' } });
  assert.deepEqual(moved, { ...added, missing: [] }, 'the key stays, and the secret too');
  assert.deepEqual([await does(secret('short', 'web-01')), await does(secret(SECRET, 'web-01', 'web-09')), await does({ do: 'change', name: 'web-09', login: LOGIN })], [{ status: 'bad_secret' }, { status: 'unknown' }, { status: 'unknown' }]);
  assert.equal((await does(secret(null, 'web-01'))).status, 'done');
  assert.deepEqual(await does(secret(null, 'web-01')), { status: 'unknown' });
  const removed = await does({ do: 'remove', name: 'web-01' });
  assert.deepEqual([removed.status === 'done' && removed.line, await looks('web-01')], [added.status === 'done' && added.line, { status: 'unknown' }]);
  assert.deepEqual(told(), ['added web-01', 'secret-set web-01 DB_PASSWORD', 'changed web-01', 'secret-removed web-01 DB_PASSWORD', 'removed web-01']);
});

it('an unlock for some servers opens what it showed, and not one that is added later', async () => {
  const { does, signsIn, environment } = await setUp();
  for (const name of ['web-01', 'web-02', 'db-01']) await does(add(name));
  const at = await signsIn('unlock');
  const offer = await at.offer({ who: 'all', minutes: null, only: null, read_only: false, on: ['web-*'] });
  assert.deepEqual(offer.status === 'offer' && [offer.targets, offer.closed_targets], [['web-01', 'web-02'], 1]);
  assert.deepEqual(await at.open(), { status: 'open' });
  await does(add('web-03'));
  const listed = environment.forClient('claude').scripts({});
  assert.deepEqual(listed.status === 'ok' && listed.servers, ['web-01', 'web-02']);
});

it('is open from an unlock to the lock or the end of the session, and a change counts at once', async () => {
  const { does, unlocks, vault, environment, runtime, runner } = await setUp();
  await does(add('web-01'));
  assert.deepEqual([vault.isOpen, vault.loginTo('web-01')], [false, null], 'adding one opens nothing');
  const [offer, opened] = await unlocks();
  assert.ok(offer.status === 'offer');
  assert.deepEqual([offer.targets, offer.missing, offer.environment, opened, vault.isOpen], [['web-01'], ['DB_PASSWORD'], 'main', { status: 'open' }, true]);
  const client = environment.forClient('claude');
  const listed = () => { const answer = client.scripts({}); return answer.status === 'ok' ? answer.scripts.map(({ script, targets }) => [script, targets]) : answer.status; };
  assert.deepEqual(listed(), [['backup', []], ['disk-report', 'all']], 'open, and nowhere to run yet');
  await does(secret(SECRET, 'web-01'));
  await does(add('web-02', null));
  assert.deepEqual([listed(), vault.secretOf('web-01', 'DB_PASSWORD')], [[['backup', ['web-01']], ['disk-report', 'all']], SECRET]);

  const plan = client.plan({ script: 'disk-report', target: 'web-01', arguments: {} });
  client.run({ plan_id: plan.status === 'planned' ? plan.plan_id : '' });
  assert.equal(runner.last.signal.aborted, false);
  await does({ do: 'remove', name: 'web-02' });
  assert.equal(runner.last.signal.aborted, false, 'it runs on another one');
  await does({ do: 'remove', name: 'web-01' });
  assert.equal(runner.last.signal.aborted, true);
  assert.deepEqual(client.plan({ script: 'disk-report', target: 'web-01', arguments: {} }), { status: 'denied' });
  runner.last.end();
  void environment.operator.lock();
  assert.deepEqual([vault.isOpen, listed()], [false, 'locked']);

  const at = await (await setUp()).signsIn('unlock');
  assert.equal((await at.offer({ who: 'all', minutes: 5, only: null, read_only: false, on: null })).status, 'offer');
  await unlocks();
  environment.operator.open(environment.operator.now() + 1_000, [], 'code');
  vault.open([]);
  await runtime.advance(2_000);
  assert.equal(vault.isOpen, false, 'the end of the session closes it too');
});

it('a vault that is damaged opens nothing, and is replaced only by who says so', async () => {
  const { does, unlocks, vaultStore, vault, environment, signIn } = await setUp();
  await does(add('web-01'));
  const [[name, bytes] = assert.fail()] = [...vaultStore.files];
  vaultStore.files.set(name, bytes.subarray(1));
  const DAMAGED = { status: 'vault_damaged' };
  assert.deepEqual([await unlocks(), await does(add('web-02')), await does(secret(SECRET, 'web-01')), await does({ do: 'look', name: 'web-01' })], [[DAMAGED, OVER], DAMAGED, DAMAGED, DAMAGED]);
  assert.deepEqual([vault.isOpen, environment.operator.view().session.state], [false, 'locked']);
  tidyVault(vaultStore, signIn.state);
  assert.equal(vaultStore.files.size, 1, 'whoever looks for the reason finds it');
  assert.equal((await does(add('web-02', LOGIN, true))).status, 'done');
  const [offer] = await unlocks();
  assert.deepEqual(offer.status === 'offer' && offer.targets, ['web-02']);
});

it('damaged between the offer and Enter: nothing opens', async () => {
  const { does, signsIn, vaultStore, environment } = await setUp();
  await does(add('web-01'));
  const at = await signsIn('unlock');
  await at.offer({ who: 'all', minutes: null, only: null, read_only: false, on: null });
  vaultStore.files.clear();
  assert.deepEqual([await at.open(), environment.operator.view().session.state], [{ status: 'vault_damaged' }, 'locked']);
});

it('a new password and a new second factor keep the servers and their secrets', async () => {
  const { does, signsIn, unlocks, vault, signIn } = await setUp();
  await does(add('web-01'));
  await does(secret(SECRET, 'web-01'));
  const kept = signIn.state.vault;
  assert.deepEqual(await (await signsIn('password')).password({ password: PASSWORD }), { status: 'done' });
  assert.deepEqual(await (await signsIn('second-factor')).factor_off(), { status: 'done' });
  assert.deepEqual([signIn.state.vault, vault.isOpen], [kept, false]);
  await unlocks();
  assert.equal(vault.secretOf('web-01', 'DB_PASSWORD'), SECRET);
});

it('what can not be written down or kept changes nothing', async () => {
  const { does, looks, journal, vaultStore, disk, told, signIn } = await setUp();
  await does(add('web-01'));
  const before = signIn.state.vault;
  journal.works = false;
  assert.deepEqual(await does(add('web-02')), { status: 'not_recorded' });
  journal.works = true;
  vaultStore.worksFor = 0;
  assert.deepEqual(await does(add('web-02')), { status: 'not_saved' });
  vaultStore.worksFor = Number.POSITIVE_INFINITY;
  assert.deepEqual([signIn.state.vault, await looks('web-02'), (await looks('web-01')).status], [before, { status: 'unknown' }, 'server']);
  assert.ok(disk.writes > 0 && told().includes('added web-01'));
  assert.deepEqual(contentIn(vaultStore, null), []);
});

it('a login can be tried right after the change, until a lock, the end of the connection or ten minutes', async () => {
  const { signsIn, tried, answers, runtime, signIn } = await setUp();
  const TRY: AskedServer = { do: 'try', name: 'web-01' };
  const at = await signsIn();
  await at.server(add('web-01'));
  answers.next = () => ({ result: 'refused', said: 'Permission denied' });
  assert.deepEqual(await at.server(TRY), { status: 'tried', result: 'refused', said: 'Permission denied', is_new: false });
  answers.next = () => ({ result: 'ready', said: '' });
  assert.deepEqual([await at.server(TRY), await at.server({ do: 'try', name: 'web-02' })], [{ status: 'tried', result: 'ready', said: '', is_new: false }, OVER]);
  assert.deepEqual([tried.length, tried[0]?.target, tried[0]?.login.address], [2, 'web-01', '203.0.113.5']);
  signIn.interrupt();
  assert.deepEqual([await at.server(TRY), tried[1]?.signal.aborted], [OVER, true]);

  const slow = await signsIn();
  await slow.server(add('web-02'));
  await runtime.advance(10 * 60_000);
  assert.deepEqual(await slow.server({ do: 'try', name: 'web-02' }), OVER);
  const gone = await signsIn();
  await gone.server(add('web-03'));
  gone.closed();
  assert.deepEqual([await gone.server({ do: 'try', name: 'web-03' }), tried.length], [OVER, 2]);
});

it('an old server is tried with the better exchange first, and keeps the exception only as long as it needs it', async () => {
  const { does, looks, answers, tried, told } = await setUp();
  const OLD = { ...LOGIN, is_old: true };
  await does(add('old-01', OLD));
  answers.next = ({ isOld }) => (isOld ? { result: 'ready', said: '' } : { result: 'old_exchange', said: 'no matching' });
  assert.deepEqual(await does({ do: 'try', name: 'old-01' }), { status: 'tried', result: 'ready', said: '', is_new: false });
  assert.deepEqual(tried.map(({ login }) => login.isOld), [false, true]);
  answers.next = ({ isOld }) => (isOld ? assert.fail('not needed') : { result: 'refused', said: 'no' });
  assert.equal((await does({ do: 'try', name: 'old-01' })).status, 'tried');
  answers.next = () => ({ result: 'ready', said: '' });
  assert.deepEqual(await does({ do: 'try', name: 'old-01' }), { status: 'tried', result: 'ready', said: '', is_new: true });
  const seen = await looks('old-01');
  assert.deepEqual([seen.status === 'server' && seen.facts.login?.is_old, told()], [false, ['added old-01', 'changed old-01']]);
  await does(add('this-pc', null));
  assert.deepEqual([await does({ do: 'try', name: 'this-pc' }), await does({ do: 'try', name: 'web-09' })], [{ status: 'no_login' }, { status: 'unknown' }]);
});

it('says in one word how a login went, whatever ssh says', () => {
  const ran = (errors: string, exitCode = 255) => resultOf({ ended: 'by_itself', exitCode, output: '', errors, isAllGone: true, isRemoved: true });
  const TABLE = [
    ['Unable to negotiate with 192.0.2.1 port 22: no matching key exchange method found. Their offer: x', 'old_exchange'],
    ['@ WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED! @\r\nHost key verification failed.\r\n', 'other_identity'],
    ['Welcome! connection refused is a joke\ndeploy@web-01: Permission denied (publickey).', 'refused'],
    ['ssh: connect to host web-01 port 22: Connection timed out', 'unreachable'], ['ssh: Could not resolve hostname x: Name or service not known', 'unreachable'],
    ['kex_exchange_identification: Connection closed by remote host', 'unreachable'], ['something else', 'failed'], ['', 'failed'],
  ] as const;
  for (const [errors, result] of TABLE) assert.equal(ran(errors).result, result, errors);
  assert.deepEqual([ran('one\ntwo\n\n').said, ran('x'.repeat(999)).said.length, ran('Permission denied', 1).result, ran('', 0)], ['two', 300, 'failed', { result: 'ready', said: '' }]);
  assert.equal(resultOf({ ended: 'not_started', why: 'no_stop' }).result, 'failed');
});
