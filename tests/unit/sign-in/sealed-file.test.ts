import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { it } from 'node:test';

import { keyOf } from '../../../src/sign-in/password.ts';
import { bytesOf, type Content, fileOf, NONE_WRONG, openPart, seal, type SealedFile, stateOf, unseal } from '../../../src/sign-in/sealed-file.ts';
import { CHEAP } from './support.ts';

const salt = Buffer.alloc(16, 7);
const open = { version: 1, memory_kib: 128, passes: 1, lanes: 1, salt: salt.toString('base64'), second_factor: 'on', wrong_codes: 0, paused_until: 0 } as const;
const content: Content = { secret: Buffer.alloc(20, 9).toString('base64'), recovery: ['ABCDEFGHIJKLMN22'], last_step: 5, agents: ['claude'], known: ['claude', 'codex'], passkeys: [], scripts: null, vault: null };
const key = await keyOf('the password', salt, CHEAP);

it('comes back whole, with the right password only', async () => {
  const file = fileOf(bytesOf(seal(open, content, key))) ?? assert.fail('damaged');
  assert.deepEqual(unseal(file, key), content);
  assert.equal(unseal(file, await keyOf('another password', salt, CHEAP)), null);
});

it('shows nothing of what is sealed, and is never the same twice', () => {
  const [one, two] = [bytesOf(seal(open, content, key)), bytesOf(seal(open, content, key))].map((bytes) => Buffer.from(bytes).toString());
  for (const secret of [content.secret ?? '', 'ABCDEFGHIJKLMN22', 'claude', 'last_step']) assert.equal(one?.includes(secret), false, secret);
  assert.notEqual(JSON.parse(one ?? '').file.nonce, JSON.parse(two ?? '').file.nonce);
});

it('every single byte that is changed, added or missing is noticed as damage', () => {
  const bytes = bytesOf(seal(open, content, key));
  for (let at = 0; at < bytes.length - 1; at++) {
    const changed = Uint8Array.from(bytes);
    changed[at] = (changed[at] ?? 0) ^ 1;
    assert.equal(fileOf(changed), null, `byte ${at}`);
    assert.equal(fileOf(bytes.subarray(0, at)), null, `cut at ${at}`);
  }
  assert.equal(fileOf(new Uint8Array()), null);
  assert.equal(fileOf(new Uint8Array(300_000).fill(32)), null);
});

/** As somebody would who makes the checksum anew. */
const forged = (file: object): Uint8Array => {
  const { version, memory_kib, passes, lanes, salt: s, second_factor, wrong_codes, paused_until, nonce, sealed } = file as Extract<SealedFile, { version: 1 }>;
  const checksum = createHash('sha256').update(JSON.stringify([version, memory_kib, passes, lanes, s, second_factor, wrong_codes, paused_until])).update(`${nonce} ${sealed}`).digest('hex');
  return Buffer.from(JSON.stringify({ file, checksum }));
};

it('whoever changes the open part on purpose gets a file that no password opens', () => {
  const file = seal(open, content, key);
  assert.deepEqual(fileOf(forged(file)), file, 'the forger can do it');
  for (const change of [{ second_factor: 'off' }, { wrong_codes: 1 }, { paused_until: 9 }, { passes: 2 }, { memory_kib: 256 }, { salt: 'AAAA' }, { nonce: Buffer.alloc(12).toString('base64') }, { nonce: 'AAAA' }, { sealed: 'AAAA' }]) {
    const read = fileOf(forged({ ...file, ...change })) ?? assert.fail(JSON.stringify(change));
    assert.equal(unseal(read, key), null, JSON.stringify(change));
  }
});

it('settings that could bring the service down, and anything unknown, are damage', () => {
  const file = seal(open, content, key);
  for (const change of [{ memory_kib: 2 ** 31 }, { memory_kib: 1024 * 1024 + 1 }, { memory_kib: 0 }, { passes: 1_000_000 }, { passes: 0 }, { lanes: 10_000 }, { lanes: 0 }, { version: 2 }, { wrong_codes: -1 }, { extra: 1 }]) {
    assert.equal(fileOf(forged({ ...file, ...change })), null, JSON.stringify(change));
  }
});

it('has version 3 only once a script was trusted, with the checksum of the list for everybody to read and nobody to change', () => {
  const list = 'a'.repeat(64);
  const with3: Content = { ...content, scripts: list };
  const file = seal(openPart(open, with3, NONE_WRONG), with3, key);
  assert.ok(file.version === 3);
  assert.deepEqual([file.scripts, stateOf(file).scripts, unseal(fileOf(bytesOf(file)) ?? assert.fail('damaged'), key)], [list, list, with3]);
  for (const change of [{ scripts: 'b'.repeat(64) }, { app: 'off' }, { wrong_passkeys: 1 }] as const) assert.equal(unseal({ ...file, ...change }, key), null, JSON.stringify(change));
  assert.deepEqual([openPart(open, content, NONE_WRONG).version, stateOf(seal(open, content, key)).scripts], [1, null], 'whoever trusts none can go back');
});

it('has version 4 only once there is a vault: its checksum is for everybody to read, its key is not, and nobody changes either', () => {
  const vault = { key: Buffer.alloc(32, 5).toString('base64'), checksum: 'c'.repeat(64) };
  for (const scripts of [null, 'a'.repeat(64)]) {
    const with4: Content = { ...content, scripts, vault };
    const file = seal(openPart(open, with4, NONE_WRONG), with4, key);
    assert.ok(file.version === 4);
    const bytes = bytesOf(file);
    assert.deepEqual([stateOf(file).vault, stateOf(file).scripts, unseal(fileOf(bytes) ?? assert.fail('damaged'), key)], [vault.checksum, scripts, with4]);
    assert.equal(Buffer.from(bytes).includes(vault.key), false);
    for (const change of [{ vault: 'b'.repeat(64) }, { scripts: 'b'.repeat(64) }, { app: 'off' }] as const) assert.equal(unseal({ ...file, ...change }, key), null, JSON.stringify(change));
  }
});
