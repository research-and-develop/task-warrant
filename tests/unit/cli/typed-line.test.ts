import assert from 'node:assert/strict';
import { it } from 'node:test';

import { TypedLine } from '../../../src/cli/typed-line.ts';

const typed = (...chunks: string[]) => {
  const line = new TypedLine();
  const states = chunks.map((chunk) => line.push(chunk));
  return [line.text, states.at(-1)];
};

const cases: readonly [name: string, chunks: string[], text: string, state: string][] = [
  ['letters, one by one', ['a', 'ä', '€', '😀'], 'aä€😀', 'more'],
  ['Enter, as each system sends it', ['geheim', '\r'], 'geheim', 'done'],
  ['a line feed', ['geheim\n'], 'geheim', 'done'],
  ['what comes after Enter is dropped', ['one\rtwo\r'], 'one', 'done'],
  ['spaces count, also at the ends', [' a b \r'], ' a b ', 'done'],
  ['backspace, both kinds, takes a whole character', ['ab😀', '\u{7f}', '\b'], 'a', 'more'],
  ['backspace with nothing there', ['\u{7f}a'], 'a', 'more'],
  ['Ctrl+U takes everything', ['wrong\u{15}right'], 'right', 'more'],
  ['Ctrl+C', ['abc\u{3}'], 'abc', 'stop'],
  ['Ctrl+D', ['\u{4}'], '', 'stop'],
  ['arrows and other keys that send several characters', ['a\u{1b}[Db\u{1b}[3~c\u{1b}OPd\u{1b}[1;5Ce'], 'abcde', 'more'],
  ['such a key in two chunks', ['a\u{1b}[', '1;5', 'Cb'], 'ab', 'more'],
  ['the key ESC alone does not eat the next one', ['\u{1b}', 'a'], 'a', 'more'],
  ['a key held with Alt', ['a\u{1b}xb'], 'ab', 'more'],
  ['pasted between marks', ['\u{1b}[200~pasted text\u{1b}[201~\r'], 'pasted text', 'done'],
  ['tabs and other control characters', ['a\tb\u{0}c\u{9b}'], 'abc', 'more'],
  ['no more than it can hold', ['x'.repeat(9_000)], 'x'.repeat(8_192), 'more'],
];
for (const [name, chunks, text, state] of cases) it(name, () => { assert.deepEqual(typed(...chunks), [text, state]); });
