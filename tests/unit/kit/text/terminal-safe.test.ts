import assert from 'node:assert/strict';
import { it } from 'node:test';

import { terminalSafe } from '../../../../src/kit/text/index.ts';

const cases: readonly (readonly [why: string, input: string, expected: string])[] = [
  ['plain text is unchanged', 'web-01 /var/log 100%', 'web-01 /var/log 100%'],
  ['letters of any script and emoji are unchanged', 'Христо 日本 👍', 'Христо 日本 👍'],
  ['an escape sequence', '\u001b[31mred', '\\u{1b}[31mred'],
  ['a one-byte control sequence introducer', '\u009b2J', '\\u{9b}2J'],
  ['line breaks, tab, bell and delete', 'a\r\n\t\u0007\u007f', 'a\\u{d}\\u{a}\\u{9}\\u{7}\\u{7f}'],
  ['bidirectional override', 'a\u202eb', 'a\\u{202e}b'],
  ['zero-width characters', 'web\u200b-01\ufeff', 'web\\u{200b}-01\\u{feff}'],
  ['Unicode line and paragraph separators', '\u2028\u2029', '\\u{2028}\\u{2029}'],
  ['invisible tag characters', '\u{e0041}', '\\u{e0041}'],
  ['letters that show nothing', 'a\u{3164}\u{34f}\u{fe01}b', 'a\\u{3164}\\u{34f}\\u{fe01}b'],
  ['spaces that are none', 'a\u{a0}\u{2003}\u{2800}b c', 'a\\u{a0}\\u{2003}\\u{2800}b c'],
  ['a lone surrogate', '\ud800x', '\\u{d800}x'],
];

for (const [why, input, expected] of cases) {
  it(why, () => {
    assert.equal(terminalSafe(input), expected);
  });
}
