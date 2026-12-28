import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { type JsonProblem, parseJson } from '../../../../src/kit/json/index.ts';

const LIMITS = { maxLength: 1000, maxDepth: 4 };

const refused: readonly (readonly [why: string, text: string, problem: JsonProblem])[] = [
  ['duplicate keys', '{"a":1,"a":2}', 'duplicate-key'],
  ['duplicate keys, one written with an escape', '{"a":1,"\\u0061":2}', 'duplicate-key'],
  ['duplicate keys in a nested object', '{"x":[{"a":1,"b":{},"a":2}]}', 'duplicate-key'],
  ['duplicate keys after a nested object', '{"a":{"b":[1,2]},"a":2}', 'duplicate-key'],
  ['duplicate __proto__', '{"__proto__":1,"__proto__":2}', 'duplicate-key'],
  ['duplicate empty keys', '{"":1,"":2}', 'duplicate-key'],
  ['a key that ends in an escaped quote, twice', '{"a\\"":1,"a\\"":2}', 'duplicate-key'],
  ['a number that becomes infinite', '[1e400]', 'number-out-of-range'],
  ['a negative number that becomes infinite', '-1e400', 'number-out-of-range'],
  ['half of a surrogate pair as an escape', '"\\ud800"', 'broken-unicode'],
  ['half of a surrogate pair as it is', '"\ud800"', 'broken-unicode'],
  ['half of a surrogate pair in a key', '{"\\udc00":1}', 'broken-unicode'],
  ['one level too deep', '[[[[[]]]]]', 'too-deep'],
  ['one level too deep, mixed', '{"a":[{"a":[{}]}]}', 'too-deep'],
  ['a trailing comma', '[1,]', 'not-json'],
  ['nothing', '', 'not-json'],
  ['two values', '1 2', 'not-json'],
  ['a byte order mark', '\ufeff1', 'not-json'],
  ['a comment', '1 // one', 'not-json'],
];

const accepted: readonly (readonly [why: string, text: string])[] = [
  ['the same key in two objects', '[{"a":1},{"a":2}]'],
  ['the same key inside and outside', '{"a":{"a":1},"b":{"a":2}}'],
  ['a key that is also a value', '{"a":"a","b":"a"}'],
  ['equal strings in a list', '["a","a"]'],
  ['strings that look like structure', '{"a":"{\\"a\\":1,\\"a\\":[[[[[[","b":"1e400"}'],
  ['keys that differ only in case', '{"a":1,"A":2}'],
  ['a whole surrogate pair', '"\\ud83d\\udc4d"'],
  ['the deepest that is allowed', '[[[[]]]]'],
  ['many lists beside each other', '[[],[],[],[],[],[]]'],
  ['spaces and line breaks', ' { "a" :\r\n [ 1 ,\t-2.5e-3 , true , null ] } '],
];

describe('parseJson', () => {
  for (const [why, text, problem] of refused) {
    it(`refuses ${why}`, () => {
      assert.deepEqual(parseJson(text, LIMITS), { ok: false, problem });
    });
  }

  for (const [why, text] of accepted) {
    it(`accepts ${why}`, () => {
      assert.deepEqual(parseJson(text, LIMITS), { ok: true, value: JSON.parse(text) });
    });
  }

  it('allows exactly the maximum length', () => {
    assert.equal(parseJson('"12345678"', { maxLength: 10, maxDepth: 1 }).ok, true);
    assert.deepEqual(parseJson('"123456789"', { maxLength: 10, maxDepth: 1 }), { ok: false, problem: 'too-long' });
  });

  it('refuses everything when a limit is not a number', () => {
    assert.equal(parseJson('[]', { maxLength: Number.NaN, maxDepth: 1 }).ok, false);
    assert.equal(parseJson('[]', { maxLength: 10, maxDepth: Number.NaN }).ok, false);
  });

  it('survives nesting far beyond the limit', () => {
    const text = '['.repeat(100_000) + ']'.repeat(100_000);
    assert.deepEqual(parseJson(text, { maxLength: text.length, maxDepth: 64 }), { ok: false, problem: 'too-deep' });
  });

  it('keeps __proto__ an ordinary field', () => {
    const result = parseJson('{"__proto__":{"admin":true}}', LIMITS);
    assert.ok(result.ok && typeof result.value === 'object' && result.value !== null);
    assert.equal(Object.getPrototypeOf(result.value), Object.prototype);
  });

  it('gives the value JSON.parse gives for 2000 random documents, and finds a repeated key in each', () => {
    const next = random(20261228);
    for (let round = 0; round < 2000; round += 1) {
      const value = { first: randomValue(next, 3), last: randomValue(next, 3) };
      const text = JSON.stringify(value, null, next(3));
      const limits = { maxLength: 1_000_000, maxDepth: 10 };
      assert.deepEqual(parseJson(text, limits), { ok: true, value }, text);
      const repeated = text.replace(/\}$/, ',"first":0}');
      assert.deepEqual(parseJson(repeated, limits), { ok: false, problem: 'duplicate-key' }, repeated);
    }
  });
});

/** Whole numbers from 0 up to, not including, `below`. Seeded, so a failure can be repeated. */
function random(seed: number): (below: number) => number {
  let state = seed;
  return (below) => {
    state = (Math.imul(state, 1_103_515_245) + 12_345) & 0x7fffffff;
    return (state >>> 8) % below;
  };
}

const TEXTS = ['', 'a', 'first', '"', '\\', '\\"', '{"a":1', ']', ',', ':', '\n', '\u2028', '👍', '__proto__x', '1e400'];

function randomValue(next: (below: number) => number, depth: number): unknown {
  const text = () => `${TEXTS[next(TEXTS.length)]}${TEXTS[next(TEXTS.length)]}`;
  const size = next(4);
  switch (next(depth > 0 ? 6 : 4)) {
    case 0:
      return text();
    case 1:
      return (next(2_000_000) - 1_000_000) / 1000 + 0;
    case 2:
      return next(2) === 0;
    case 3:
      return null;
    case 4:
      return Array.from({ length: size }, () => randomValue(next, depth - 1));
    default:
      return Object.fromEntries(Array.from({ length: size }, () => [text(), randomValue(next, depth - 1)]));
  }
}
