/** With passkeys in the file: what counts, what can go, and what the file says about it. */
import assert from 'node:assert/strict';
import { it } from 'node:test';

import { bytesOf, type Content, fileOf, isNewer, NONE_WRONG, openPart, seal, type SealedFile, unseal } from '../../../src/sign-in/sealed-file.ts';
import { whyNotAdd } from '../../../src/sign-in/factors.ts';
import { keyOf } from '../../../src/sign-in/password.ts';
import { Authenticator, ORIGIN } from './authenticator.ts';
import { atPage } from './page.support.ts';
import { CHEAP, finished, granted, PASSWORD, signInOf, yes } from './support.ts';

const CHALLENGE = Buffer.alloc(32, 5).toString('base64url');
const proof = (key: Authenticator, twist = {}) => ({ used: key.use(CHALLENGE, twist), expected: { challenge: CHALLENGE, origin: ORIGIN } });

async function withKeys(...names: string[]) {
  const all = await atPage();
  const keys = [];
  for (const name of names) keys.push(await all.add(name));
  const signIn = (what: Parameters<typeof all.signIn.attempt>[2], { purpose = 'unlock' as Parameters<typeof all.signIn.attempt>[0], password = PASSWORD, by = all.signIn } = {}) => finished(by.attempt(purpose, password, what), all.runtime);
  const remove = async (name: string, with_: Parameters<typeof signIn>[0]) => all.signIn.removeFactor(granted(await signIn(with_, { purpose: 'second-factor' })), name, yes);
  return { ...all, keys, signsIn: signIn, remove };
}

it('each passkey counts with the password, and with nothing else', async () => {
  const { keys: [one, two], signsIn, wrong } = await withKeys('laptop', 'phone');
  assert.ok(one && two);
  for (const key of [one, two]) {
    const signed = await signsIn(proof(key));
    assert.equal(signed.status === 'signed_in' && signed.factor, 'passkey');
  }
  const before = wrong.length;
  assert.equal((await signsIn(proof(one), { password: 'not the right password' })).status, 'wrong');
  assert.equal((await signsIn(proof(new Authenticator()))).status, 'wrong', 'one that nobody added');
  assert.equal((await signsIn(proof(new Authenticator('ES256', one.id)))).status, 'wrong', 'the id of ours with another key');
  assert.deepEqual(wrong.slice(before), ['wrong-password', 'wrong-passkey', 'wrong-passkey']);
});

it('a wrong one is counted, also over a restart, and causes no pause', async () => {
  const { keys: [key], signsIn, again, phone } = await withKeys('laptop');
  assert.ok(key);
  await signsIn(proof(key, { flags: 1 }));
  const told = await signsIn(await phone.nextCode());
  assert.deepEqual(told.status === 'signed_in' && told.wrong.passkeys, 1);
  for (let count = 0; count < 7; count++) await signsIn(proof(key, { flags: 1 }));
  const { signIn } = again();
  const signed = await signsIn(await phone.nextCode(), { by: signIn });
  assert.deepEqual(signed.status === 'signed_in' && signed.wrong, { passwords: 0, codes: 0, passkeys: 7 });
});

it('works while codes are paused, and ends the pause', async () => {
  const { keys: [key], signsIn, phone } = await withKeys('laptop');
  assert.ok(key);
  for (let count = 0; count < 5; count++) await signsIn('000000');
  assert.equal((await signsIn(await phone.nextCode())).status, 'paused');
  const signed = await signsIn(proof(key));
  assert.deepEqual(signed.status === 'signed_in' && signed.wrong.codes, 5);
  assert.equal((await signsIn(await phone.nextCode())).status, 'signed_in');
});

it('without the app the password alone opens nothing, and no code does', async () => {
  const { keys: [key], signsIn, phone, remove, signIn, again } = await withKeys('laptop');
  assert.ok(key);
  assert.equal(await remove('app', await phone.nextCode()), 'done');
  assert.deepEqual(signIn.state, { is: 'ready', app: false, passkeys: [key.id], scripts: null, vault: null });
  for (const code of ['', '000000', await phone.nextCode()]) assert.equal((await signsIn(code)).status, 'wrong', code);
  assert.equal((await signsIn(phone.recovery[1] ?? '')).status, 'signed_in');
  const later = await signsIn(proof(key), { by: again().signIn });
  assert.equal(later.status, 'signed_in');
});

it('the last factor stays, whichever it is, and what isn\'t there can\'t go', async () => {
  const { keys: [one, two], phone, remove, signIn } = await withKeys('laptop', 'phone');
  assert.ok(one && two);
  assert.equal(await remove('tablet', proof(one)), 'unknown');
  assert.equal(await remove('app', await phone.nextCode()), 'done');
  assert.equal(await remove('app', proof(one)), 'unknown');
  assert.equal(await remove('laptop', proof(one)), 'done');
  assert.equal(await remove('phone', proof(two)), 'last');
  assert.deepEqual(signIn.state.passkeys, [two.id]);
  const { remove: other, phone: only } = await withKeys();
  assert.equal(await other('app', await only.nextCode()), 'last');
});

it('the app stays when no recovery code is left: a lost passkey would lock its owner out', async () => {
  const { phone, remove, signsIn, signIn } = await withKeys('laptop');
  for (const code of phone.recovery) await signsIn(code);
  assert.equal(await remove('app', await phone.nextCode()), 'no_recovery');
  assert.equal(signIn.state.app, true);
});

it('one that was removed never counts again, not even its old answer', async () => {
  const { keys: [one], remove, signsIn, phone } = await withKeys('laptop', 'phone');
  assert.ok(one);
  assert.equal(await remove('laptop', await phone.nextCode()), 'done');
  assert.equal((await signsIn(proof(one))).status, 'wrong');
});

it('a new second factor, and none at all, take the passkeys away', async () => {
  for (const how of ['new', 'off']) {
    const { keys: [key], signsIn, signIn, phone, disk } = await withKeys('laptop');
    assert.ok(key);
    const grant = granted(await signsIn(proof(key), { purpose: 'second-factor' }));
    if (how === 'off') assert.equal(await signIn.turnFactorOff(grant, yes), 'done');
    else {
      phone.secret = signIn.beginFactor(grant) ?? assert.fail('over');
      const codes = signIn.confirmApp(grant, phone.code());
      assert.equal(await signIn.confirmRecovery(grant, String(codes[0]), yes), 'done');
    }
    assert.deepEqual([signIn.state.passkeys, signIn.state.app], [[], how === 'new']);
    assert.equal(JSON.parse(Buffer.from(disk.bytes ?? []).toString()).file.version, 1, 'an older TaskWarrant can read it again');
  }
});

it('can only be added after a sign-in for it, under a new name, and not without a factor before', async () => {
  const { keys: [one], signsIn, signIn, phone } = await withKeys('laptop');
  assert.ok(one);
  const key = { ...new Authenticator().stored, name: 'phone' };
  for (const purpose of ['unlock', 'password', 'second-factor'] as const) {
    assert.equal(await signIn.addPasskey(granted(await signsIn(await phone.nextCode(), { purpose })), key, yes), 'over', purpose);
  }
  for (const wrong of [{ ...key, name: 'laptop' }, { ...key, name: 'app' }, { ...key, name: 'A b' }, { ...key, id: one.id }]) {
    assert.equal(await signIn.addPasskey(granted(await signsIn(await phone.nextCode(), { purpose: 'passkey' })), wrong, yes), 'over', wrong.name);
  }
  await signIn.turnFactorOff(granted(await signsIn(await phone.nextCode(), { purpose: 'second-factor' })), yes);
  assert.equal(await signIn.addPasskey(granted(await signsIn('', { purpose: 'passkey' })), key, yes), 'over', 'there would be no recovery codes');
});

const salt = Buffer.alloc(16, 7);
const key = await keyOf('the password', salt, CHEAP);
const hard = { memory_kib: 128, passes: 1, lanes: 1, salt: salt.toString('base64') };
const content: Content = { secret: null, recovery: ['ABCDEFGHIJKLMN22'], last_step: 0, agents: [], known: [], passkeys: [{ ...new Authenticator().stored, name: 'laptop', added: 9 }], scripts: null, vault: null };

it('there are at most twenty', () => {
  const many = (count: number) => ({ ...content, passkeys: Array.from({ length: count }, (_, at) => ({ ...new Authenticator('Ed25519').stored, name: `key-${at}`, added: 9 })) });
  assert.deepEqual([19, 20].map((count) => whyNotAdd(many(count), 'one-more')), [null, 'too_many']);
});

it('the file has version 2 only with a passkey, and comes back whole', () => {
  const file = seal(openPart(hard, content, { ...NONE_WRONG, wrong_passkeys: 3 }), content, key);
  assert.ok(file.version === 2);
  assert.deepEqual([file.app, file.passkeys, file.wrong_passkeys], ['off', [content.passkeys[0]?.id], 3]);
  assert.deepEqual(unseal(fileOf(bytesOf(file)) ?? assert.fail('damaged'), key), content);
  for (const secret of ['laptop', content.passkeys[0]?.key ?? '']) assert.equal(Buffer.from(bytesOf(file)).includes(secret), false, secret);
  assert.equal(openPart(hard, { ...content, passkeys: [] }, NONE_WRONG).version, 1);
});

it('whoever changes its open part gets a file that no password opens', () => {
  const file = seal(openPart(hard, content, NONE_WRONG), content, key);
  assert.ok(file.version === 2);
  const id = new Authenticator().id;
  for (const change of [{ app: 'on' }, { passkeys: [id] }, { passkeys: [] }, { passkeys: [...file.passkeys, id] }, { wrong_passkeys: 1 }, { wrong_codes: 1 }] as const) {
    assert.equal(unseal({ ...file, ...change } as SealedFile, key), null, JSON.stringify(change));
  }
});

it('a file of a later version is neither damaged nor ours', () => {
  const newer = (version: unknown) => Buffer.from(JSON.stringify({ file: { version, anything: [1] }, checksum: 'x' }));
  assert.deepEqual([5, 6, 4, 1, '5', null].map((version) => isNewer(newer(version))), [true, true, false, false, false, false]);
  assert.equal(isNewer(Buffer.from('half a file')), false);
  assert.equal(signInOf({ bytes: newer(5), store: async () => true } as never, { time: 0, elapsed: () => 0 } as never).signIn.state.is, 'damaged', 'whoever forgets to ask opens nothing');
});
