import assert from 'node:assert/strict';
import { it } from 'node:test';

import { copiesToRemove, copyName, newestCopies, readCopyName } from '../../../../src/core/backup/copies.ts';
import { dayAfter } from '../../../../src/kit/time/index.ts';

const ID = '3f9a1c20';
const name = (number: number, day = '2027-01-02', id = ID) => copyName({ id, number, day });
const numbers = (names: readonly string[]) => names.map((one) => readCopyName(one)?.number);

it('knows its own files by their exact form', () => {
  assert.equal(name(12), 'taskwarrant-3f9a1c20-000012-2027-01-02.backup');
  assert.deepEqual(readCopyName(name(1_234_567)), { id: ID, number: 1_234_567, day: '2027-01-02' });
  for (const other of ['taskwarrant-3f9a1c20-000012-2027-01-02-PC.backup', 'taskwarrant-3f9a1c20-000012-2027-01-02 (1).backup', 'taskwarrant-3f9a1c20-000012-2027-02-30.backup', 'taskwarrant-3f9a1c20-0000012-2027-01-02.backup', `${name(12)}.new`, `x${name(12)}`, '../x.backup', '']) assert.equal(readCopyName(other), null, other);
});

it('keeps the five newest, and the last one of each of five earlier days', () => {
  // Six servers with their secrets in one evening, after a change on each of eight days.
  const before = Array.from({ length: 16 }, (_, at) => name(at + 1, dayAfter('2026-12-20', Math.floor(at / 2)) ?? ''));
  const evening = Array.from({ length: 12 }, (_, at) => name(at + 17));
  const all = [...before, ...evening].reverse();
  const gone = copiesToRemove(all, name(28));
  assert.deepEqual(numbers(all.filter((one) => !gone.includes(one))), [28, 27, 26, 25, 24, 16, 14, 12, 10, 8]);
  // One after the other, as it really happens: never more than ten, and always the newest.
  let there: string[] = [];
  for (const [at, one] of [...before, ...evening].entries()) {
    there = [...there, one].filter((each, _, now) => !copiesToRemove(now, one).includes(each));
    assert.ok(there.length <= 10 && there.includes(one), `${at}: ${there.length}`);
  }
  assert.deepEqual(numbers(there), [8, 10, 12, 14, 16, 24, 25, 26, 27, 28]);
});

it('removes nothing of others, nothing newer, and nothing it does not understand', () => {
  const others = [...Array.from({ length: 20 }, (_, at) => name(at + 1, '2027-01-02', 'aaaaaaaa')), 'notes.txt', `${name(3)}.new`, 'taskwarrant-3f9a1c20-000003-2027-01-02 (1).backup'];
  const mine = Array.from({ length: 20 }, (_, at) => name(at + 1));
  const gone = copiesToRemove([...others, ...mine], name(10));
  assert.deepEqual(numbers(gone), [5, 4, 3, 2, 1], 'not 11 to 20, although a clock or another computer may have made them');
  assert.ok(gone.every((one) => mine.includes(one)));
  assert.deepEqual([copiesToRemove(mine, 'notes.txt'), copiesToRemove([], name(1))], [[], []]);
});

it('goes by the number when a clock was set back', () => {
  const names = [name(1, '2030-01-01'), name(2, '2027-01-01'), name(3, '2027-01-02')];
  assert.deepEqual([newestCopies(names), copiesToRemove(names, name(3, '2027-01-02'))], [[name(3, '2027-01-02')], []]);
  assert.deepEqual(newestCopies([...names, name(1, '2027-01-02', 'aaaaaaaa'), 'notes.txt']), [name(3, '2027-01-02'), name(1, '2027-01-02', 'aaaaaaaa')]);
});
