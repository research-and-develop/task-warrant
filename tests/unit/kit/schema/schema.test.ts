import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { anything, choice, dictionary, either, integer, list, literal, object, oneOf, record, type Schema, string } from '../../../../src/kit/schema/index.ts';

const word = string({ maxLength: 3, pattern: '^\\p{L}+$', description: 'letters' });
const size = integer({ min: 0, max: 10 });
const point = object({ x: size, y: size });

const inherited: unknown = Object.create({ x: 1, y: 2 });
const withSymbol = { x: 1, y: 2, [Symbol('z')]: 3 };

const cases: readonly (readonly [kind: string, schema: Schema<unknown>, good: readonly unknown[], bad: readonly unknown[]])[] = [
  ['string', word, ['a', 'abc', 'яяя', '𝒳𝒳𝒳'], ['', 'abcd', '𝒳𝒳𝒳𝒳', 'a1', 'a\n', '\ud800', 1, null, undefined, ['a'], new String('a'), 'a'.repeat(1_000_000)]],
  ['integer', size, [0, 10, 1.0], [-1, 11, 0.5, '1', Number.NaN, Number.POSITIVE_INFINITY, null, undefined, 1n, true]],
  ['either', either(object({ a: size }), object({ b: size, c: size }), object({})), [{ a: 1 }, { b: 1, c: 2 }, {}], [{ a: 1, b: 1 }, { b: 1 }, { a: 1, b: 1, c: 1 }, { a: '1' }, { d: 1 }, null, [], 'a']],
  ['integer without a maximum', integer({ min: 0 }), [Number.MAX_SAFE_INTEGER], [Number.MAX_SAFE_INTEGER + 1, 1e300]],
  ['literal', literal('demo'), ['demo'], ['Demo', 'demo ', '', null, undefined, ['demo']]],
  ['list', list(size, { maxItems: 2 }), [[], [1], [1, 2]], [[1, 2, 3], ['1'], [1, undefined], {}, 'ab', null, { length: 1, 0: 1 }]],
  ['object', point, [{ x: 1, y: 2 }, Object.assign(Object.create(null), { x: 1, y: 2 })], [
    {}, { x: 1 }, { x: 1, y: '2' }, { x: 1, y: 2, z: 3 }, { x: 1, y: undefined }, inherited, withSymbol, [1, 2], null, 'x', new Map(),
    JSON.parse('{"x":1,"y":2,"__proto__":{}}'), { x: 1, y: 2, constructor: 1 },
  ]],
  ['one of', oneOf('a', 'b'), ['a', 'b'], ['c', '', 'A', null, undefined, ['a'], 0]],
  ['nothing', literal(null), [null], [undefined, 0, '', 'null', {}]],
  ['anything', anything(), [1, null, undefined, {}, 'x'], []],
  ['dictionary', dictionary(size), [{}, { a: 1, b: 2 }], [{ a: '1' }, { a: 1, b: 11 }, [], null, 'a', new Map()]],
  ['choice', choice<unknown>('kind', { a: object({ kind: literal('a'), x: size }), b: object({ kind: literal('b') }) }), [{ kind: 'a', x: 1 }, { kind: 'b' }], [
    {}, { kind: 'c' }, { kind: 'a' }, { kind: 'b', x: 1 }, { kind: 'constructor' }, { kind: '__proto__' }, { kind: 1 }, Object.create({ kind: 'b' }), null, 'a', [],
  ]],
  ['record', record(), [{}, { a: 1 }], [[], null, 'a', new Date(0)]],
];

for (const [kind, schema, good, bad] of cases) {
  describe(kind, () => {
    it('accepts what fits', () => {
      assert.deepEqual(good.filter((value) => !schema.parse(value).ok), []);
    });
    it('refuses everything else', () => {
      assert.deepEqual(bad.filter((value) => schema.parse(value).ok), []);
    });
  });
}

describe('schemas', () => {
  it('say where each problem is and what is expected, never what was received', () => {
    const nested = object({ name: word, points: list(point, { maxItems: 5 }) });
    const result = nested.parse({ name: 'secret-1', points: [{ x: 1, y: 2 }, { x: 'secret-2', secret3: 1 }], secret4: 1 });
    assert.ok(!result.ok);
    assert.deepEqual(result.problems.map(({ path }) => path), ['', 'name', 'points[1]', 'points[1].x', 'points[1].y']);
    assert.doesNotMatch(JSON.stringify(result), /secret/);
  });

  it('refuse a field that only Object.prototype has', () => {
    assert.equal(object({ constructor: record() }).parse({}).ok, false);
    assert.equal(object({ ['__proto__']: record() }).parse({}).ok, false);
  });

  it('give a frozen copy, so a later change to the input has no effect', () => {
    const input = { x: 1, y: 2 };
    const result = point.parse(input);
    input.x = 9;
    assert.ok(result.ok);
    assert.deepEqual(result.value, { x: 1, y: 2 });
    assert.ok(Object.isFrozen(result.value));
  });

  it('refuse broken Unicode, whatever the pattern allows', () => {
    const anything = string({ maxLength: 9, pattern: '', description: 'any text' });
    assert.deepEqual([anything.parse('a\ud800').ok, anything.parse('a👍').ok], [false, true]);
  });

  it('turn -0 into 0', () => {
    const result = size.parse(-0);
    assert.ok(result.ok && Object.is(result.value, 0));
  });

  it('describe themselves as JSON Schema', () => {
    assert.deepEqual(object({ mode: literal('demo'), words: list(word, { maxItems: 2 }), size }).jsonSchema, {
      type: 'object',
      properties: {
        mode: { const: 'demo' },
        words: { type: 'array', items: { type: 'string', maxLength: 3, pattern: '^\\p{L}+$', description: 'letters' }, maxItems: 2 },
        size: { type: 'integer', minimum: 0, maximum: 10 },
      },
      required: ['mode', 'words', 'size'],
      additionalProperties: false,
    });
  });

  it('type the value they checked', () => {
    const result = point.parse({ x: 1, y: 2 });
    assert.ok(result.ok);
    const x: number = result.value.x;
    // @ts-expect-error: a field that was not declared
    const z: unknown = result.value.z;
    assert.deepEqual([x, z], [1, undefined]);
  });
});

it('either: is described as one object, and explains what is wrong with the form that fits best', () => {
  const schema = either(object({ id: word, one: size }), object({ id: word, many: list(size, { maxItems: 2 }) }));
  assert.deepEqual(schema.jsonSchema, { type: 'object', properties: { id: word.jsonSchema, one: size.jsonSchema, many: list(size, { maxItems: 2 }).jsonSchema }, required: ['id'], additionalProperties: false });
  const problems = (value: unknown) => { const parsed = schema.parse(value, 'x'); return parsed.ok ? [] : parsed.problems.map(({ path }) => path); };
  assert.deepEqual([problems({ id: 'a', many: [1, 99] }), problems({ id: 'a' }), problems({ id: 1, one: 1 })], [['x.many[1]'], ['x.one'], ['x.id']]);
});
