import assert from 'node:assert/strict';
import { it } from 'node:test';

import { type Change, changesBetween, partsOf } from '../../../../src/kit/diff/index.ts';

const side = (changes: readonly Change[], without: Change['kind']) => changes.filter(({ kind }) => kind !== without).map(({ text }) => text).join('\n');
const short = (changes: readonly Change[]) => changes.map(({ kind, text }) => `${{ same: ' ', gone: '-', new: '+' }[kind]}${text}`);

it('shows what went and what came, and nothing else', () => {
  assert.deepEqual(short(changesBetween('a\nb\nc\nd', 'a\nx\nc\nd\ne')), [' a', '-b', '+x', ' c', ' d', '+e']);
  assert.deepEqual(short(changesBetween('a', 'a')), [' a']);
  assert.deepEqual(short(changesBetween('a\n', 'a')), [' a', '-'], 'the last line end is a change too');
});

it('holds both texts whole, whatever they are', () => {
  for (let round = 0; round < 3_000; round++) {
    const text = () => Array.from({ length: Math.floor(Math.random() * 12) }, () => 'abc '[Math.floor(Math.random() * 4)]).join('\n');
    const [before, now] = [text(), text()];
    const changes = changesBetween(before, now);
    assert.deepEqual([side(changes, 'new'), side(changes, 'gone')], [before, now]);
    if (before === now) assert.ok(changes.every(({ kind }) => kind === 'same'));
  }
});

it('takes less than a second for the largest texts, also when they have nothing in common', () => {
  const lines = (count: number, of: (at: number) => string) => Array.from({ length: count }, (_, at) => of(at)).join('\n');
  for (const [before, now] of [[lines(3_000, String), lines(3_000, (at) => String(at % 7))], [lines(50_000, () => ''), lines(50_000, () => 'a')], [lines(3_001, (at) => `a${at}`), lines(3_001, (at) => `b${at}`)]] as const) {
    const began = performance.now();
    const changes = changesBetween(before, now);
    assert.ok(performance.now() - began < 1_000);
    assert.deepEqual([side(changes, 'new') === before, side(changes, 'gone') === now], [true, true]);
  }
});

it('leaves out what is far from any change, and says where each part begins', () => {
  const before = Array.from({ length: 40 }, (_, at) => String(at + 1));
  const now = [...before.slice(0, 9), 'x', ...before.slice(10, 29), ...before.slice(30), 'y'];
  const parts = partsOf(changesBetween(before.join('\n'), now.join('\n')), 2);
  assert.deepEqual(parts.map((part) => [part.before, part.now, short(part.changes)]), [
    [8, 8, [' 8', ' 9', '-10', '+x', ' 11', ' 12']],
    [28, 28, [' 28', ' 29', '-30', ' 31', ' 32']],
    [39, 38, [' 39', ' 40', '+y']],
  ]);
  assert.deepEqual(partsOf(changesBetween('a\nb', 'a\nb')), []);
});
