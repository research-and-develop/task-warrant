import assert from 'node:assert/strict';
import { it } from 'node:test';

import { base32 } from '../../../src/kit/base32/index.ts';
import { appCode, newRecoveryCodes, readCode, stepOf } from '../../../src/sign-in/codes.ts';
import { HARD, isGoodPassword, keyOf } from '../../../src/sign-in/password.ts';
import { pauseAfter } from '../../../src/sign-in/pause.ts';

const SECRET = Buffer.from('12345678901234567890');

it('RFC 6238, appendix B: the last six digits of its codes', () => {
  for (const [seconds, code] of [[59, '287082'], [1111111109, '081804'], [1111111111, '050471'], [1234567890, '005924'], [2000000000, '279037'], [20000000000, '353130']] as const) {
    assert.equal(appCode(SECRET, Math.floor(seconds / 30)), code);
  }
});

it('RFC 4648: base32, without filling', () => {
  for (const [text, encoded] of [['', ''], ['f', 'MY'], ['fo', 'MZXQ'], ['foo', 'MZXW6'], ['foob', 'MZXW6YQ'], ['fooba', 'MZXW6YTB'], ['foobar', 'MZXW6YTBOI']] as const) {
    assert.equal(base32(Buffer.from(text)), encoded);
  }
  assert.equal(base32(SECRET), 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
});

it('Argon2id gives what its reference implementation gives', async () => {
  const key = await keyOf('password', Buffer.from('somesalt'), { memoryKib: 65_536, passes: 2, lanes: 1 });
  assert.equal(Buffer.from(key).toString('hex'), '09316115d5cf24ed5a15a31a3ba326e5cf32edc24702987c02b6566f61913cf7');
  assert.ok(HARD.memoryKib >= 64 * 1024 && HARD.passes >= 3, 'not weaker than RFC 9106 recommends where memory is short');
});

it('the step before and the one after count, and no other', () => {
  const now = 1_000 * 30_000 + 12_345;
  const found = [-2, -1, 0, 1, 2].map((off) => stepOf(SECRET, appCode(SECRET, 1_000 + off), now));
  assert.deepEqual(found, [null, 999, 1_000, 1_001, null]);
  for (const time of [Number.NaN, Number.POSITIVE_INFINITY, -1, 0]) assert.equal(stepOf(SECRET, appCode(SECRET, 0), time), null);
});

it('a code is read as people type it', () => {
  assert.deepEqual(readCode(' 123 456 '), { kind: 'app', code: '123456' });
  assert.deepEqual(readCode('abcd-efgh ijkl-mn22'), { kind: 'recovery', code: 'ABCDEFGHIJKLMN22' });
  for (const typed of ['', '12345', '1234567', '١٢٣٤٥٦', 'ABCDEFGHIJKLMN21', 'ABCDEFGHIJKLMN222']) assert.equal(readCode(typed).kind, 'neither', typed);
});

it('recovery codes: eight, all different, and they can be read back', () => {
  const codes = newRecoveryCodes();
  assert.equal(new Set(codes).size, 8);
  for (const code of codes) assert.deepEqual(readCode(code), { kind: 'recovery', code });
});

it('a password: 15 characters as a person counts them, and the same for each way to type it', async () => {
  assert.deepEqual(['a'.repeat(14), 'a'.repeat(15), 'a'.repeat(256), 'a'.repeat(257)].map(isGoodPassword), [false, true, true, false]);
  assert.equal(isGoodPassword('a\u{308}'.repeat(14)), false, 'fourteen characters, typed with two keys each');
  assert.equal(isGoodPassword('😀'.repeat(15)), true);
  const cheap = { memoryKib: 128, passes: 1, lanes: 1 };
  const [one, two, other] = await Promise.all(['\u{e4}', 'a\u{308}', 'a'].map((password) => keyOf(password, Buffer.alloc(16), cheap)));
  assert.deepEqual(one, two);
  assert.notDeepEqual(one, other);
});

it('the pause: none for four wrong codes, then a minute, twice as long each time, up to a day', () => {
  const minutes = [0, 4, 5, 6, 7, 15, 16, 1_000, Number.MAX_SAFE_INTEGER].map((count) => pauseAfter(count) / 60_000);
  assert.deepEqual(minutes, [0, 0, 1, 2, 4, 1_024, 1_440, 1_440, 1_440]);
});
