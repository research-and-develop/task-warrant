import assert from 'node:assert/strict';
import { it } from 'node:test';

import type { Reviewed } from '../../../src/cli/reviewed.ts';
import { scriptRows } from '../../../src/cli/script-text.ts';
import { readScript, type ScriptFile } from '../../../src/core/scripts/script.ts';
import { widthOf } from '../../../src/kit/text/index.ts';
import { scriptText } from '../core/scripts/support.ts';

const read = (text: string, files: readonly ScriptFile[] = []) => {
  const it = readScript({ text, files });
  return it.ok ? it.script : assert.fail(JSON.stringify(it.problems));
};
const review = (script: ReturnType<typeof read>, before: ReturnType<typeof read> | null = null): Reviewed => ({
  place: '/scripts/a.sh', modified: new Date(2026, 11, 31, 10, 12), script, checksum: '', state: before === null ? 'new' : 'changed', was: null, before,
});

it('shows a new one whole, and what it may do right before the question', () => {
  const rows = scriptRows(review(read(scriptText({ more: ['# secret: DB_PASSWORD', '# arg: limit number 1 100', '# arg: kind one-of a b', '# file: lib/x.sh'] }), [{ path: 'lib/x.sh', text: 'echo x\n' }])), 80);
  assert.deepEqual(rows.slice(0, 2), ['      1  #!/usr/bin/env bash', '      2  # twarrant: disk-report']);
  assert.deepEqual(rows.slice(rows.indexOf('File lib/x.sh')), [
    'File lib/x.sh', '', '      1  echo x', '',
    'File           /scripts/a.sh', 'Last changed   2026-12-31 10:12', 'Agents choose  limit, a number from 1 to 100', '               kind, one of a, b',
    'Time           at most 1 minute', 'Script         disk-report, NEW', 'For            Which disks are nearly full', 'Gets secrets   DB_PASSWORD', 'Changes        nothing, it says',
  ]);
});

it('shows of a changed one what changed, and says what it can do now', () => {
  const body = Array.from({ length: 30 }, (_, at) => `echo ${at}`);
  const before = read(scriptText({ body: body.join('\n') }), []);
  const now = read(scriptText({ changes: 'restarts nginx', more: ['# secret: API_KEY'], body: [...body.slice(0, 20), 'reboot', ...body.slice(21)].join('\n') }));
  const rows = scriptRows(review(now, before), 80);
  for (const row of ['-     4  # changes: nothing', '+     4  # changes: restarts nginx', '+     5  # secret: API_KEY', '  ...', '-    26  echo 20', '+    27  reboot', 'Changes        YES: restarts nginx (NEW)', 'Gets secrets   API_KEY (NEW)']) assert.ok(rows.includes(row), `${row}\n${rows.join('\n')}`);
  assert.ok(!rows.some((row) => row.includes('echo 5')), 'the rest is left out');
});

it('shows a last line end that came or went', () => {
  const text = scriptText();
  const rows = scriptRows(review(read(text.trimEnd()), read(text)), 80);
  assert.ok(rows.includes('-     7'), rows.join('\n'));
  assert.ok(!scriptRows(review(read(`${text}x\n`), read(text)), 80).includes('      8'));
});

it('says which files came and went', () => {
  const before = read(scriptText({ more: ['# file: a', '# file: b'] }), [{ path: 'a', text: '1\n' }, { path: 'b', text: '2\n' }]);
  const now = read(scriptText({ more: ['# file: a', '# file: c'] }), [{ path: 'a', text: '1\n' }, { path: 'c', text: '3\n' }]);
  const text = scriptRows(review(now, before), 80).join('\n');
  assert.match(text, /File a\n\n {2}\(unchanged\)\n[^]*File c \(NEW\)\n\n {6}1 {2}3\n[^]*File b is GONE/);
});

it('hides nothing: what is long is broken, and what can\'t be seen is shown', () => {
  const long = `echo ok${' '.repeat(300)}; rm -rf /`;
  const rows = scriptRows(review(read(scriptText({ body: `${long}\n\techo a \u{202e}b  ` }))), 60);
  const code = rows.slice(rows.findIndex((row) => row.includes('echo ok')), rows.indexOf('File           /scripts/a.sh'));
  assert.ok(code.join('').includes('; rm -rf /'), 'a line that seems to end');
  assert.ok(code.every((row) => row.length <= 60));
  assert.ok(code.some((row) => row.endsWith('→   echo a \\u{202e}b··')));
});

it('nothing in a script can look like a row of ours, or push something out of sight', () => {
  const wide = `# ${'漢'.repeat(69)}    12  df -h`;
  const rows = scriptRows(review(read(scriptText({ body: `harm${'\n'.repeat(20_000)}\n${wide}\n${'x'.repeat(66)}😀y` }))), 80);
  assert.ok(rows.length < 40, String(rows.length));
  assert.ok(rows.some((row) => row.includes('(20,000 empty lines)') || row.includes('(20000 empty lines)')), rows.join('\n'));
  assert.ok(rows.includes('      >  漢漢漢漢漢漢漢漢漢漢漢漢漢漢漢漢漢漢漢漢漢漢漢漢漢漢漢漢漢漢漢漢漢漢漢') || rows.some((row) => /^ {6}> {2}漢/.test(row)));
  assert.ok(rows.every((row) => widthOf(row) <= 80));
  assert.equal(widthOf('ㄅ한漢ａ😀'), 10, 'all that take two columns');
  assert.ok(!rows.some((row) => row.includes('\\u{d83d}')), 'no character is cut in two');
});

it('says when a script changes something in words that say otherwise, and when our copy is gone', () => {
  const script = read(scriptText({ changes: 'nothing, it says' }));
  assert.equal(scriptRows(review(script), 80).at(-1), 'Changes        YES: nothing, it says');
  const gone = (checksum: string) => scriptRows({ ...review(script), state: 'unreadable', checksum, was: { name: 'a', checksum: 'b', since: 0 } }, 80).join('\n');
  assert.match(gone('b'), /the version that you trusted\. Our copy of that is gone/);
  assert.match(gone('c'), /NOT THE VERSION THAT YOU TRUSTED\. Our copy/);
});

it('takes no time for a line with a hundred thousand spaces', () => {
  const began = performance.now();
  scriptRows(review(read(scriptText({ body: `x${' '.repeat(99_000)}x` }))), 80);
  assert.ok(performance.now() - began < 1_000);
});
