import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { it } from 'node:test';

import { canonical, MAX_SCRIPT_BYTES, readScript, type ScriptFile } from '../../../../src/core/scripts/script.ts';
import { whatChanged } from '../../../../src/core/scripts/what-changed.ts';
import { scriptText } from './support.ts';

const good = (text: string, files: readonly ScriptFile[] = []) => {
  const read = readScript({ text, files });
  return read.ok ? read.script : assert.fail(JSON.stringify(read.problems));
};
const problems = (text: string, files: readonly ScriptFile[] = []) => {
  const read = readScript({ text, files });
  return read.ok ? [] : read.problems;
};
const LIB = { path: 'lib/a.sh', text: 'echo a\n' };

it('is the same with the line ends of Windows, and different with any other change', () => {
  const text = scriptText({ more: ['# file: lib/a.sh'] });
  const one = canonical(good(text, [LIB]));
  assert.equal(canonical(good(text.replaceAll('\n', '\r\n'), [{ ...LIB, text: 'echo a\r\n' }])), one);
  const others = [good(`${text} `, [LIB]), good(text, [{ ...LIB, text: 'echo b\n' }]), good(text.replace('a.sh', 'b.sh'), [{ ...LIB, path: 'lib/b.sh' }]), good(text.replace('df -h', 'df\t-h'), [LIB])];
  assert.equal(new Set([one, ...others.map(canonical)]).size, 5);
});

it('has the same checksum whatever the order of its files', () => {
  const [a, b] = [{ path: 'a', text: '1' }, { path: 'b', text: '2' }];
  const text = scriptText({ more: ['# file: b', '# file: a'] });
  assert.equal(canonical(good(text, [a, b])), canonical(good(text, [b, a])));
});

it('comes with exactly the files that it names', () => {
  const text = scriptText({ more: ['# file: lib/a.sh'] });
  for (const files of [[], [LIB, { path: 'b', text: '' }], [{ ...LIB, path: 'lib/A.sh' }], [LIB, LIB]]) assert.deepEqual(problems(text, files).map(({ expected }) => expected), ['exactly the files that it names']);
});

it('is text that a person can see', () => {
  for (const hidden of ['\u{0}', '\u{1b}[2J', 'a\rb', '\u{7f}', '\u{9b}', '\u{d800}', '// a comment\u{2028}harm()', '\u{2029}']) {
    assert.equal(problems(scriptText({ body: hidden })).length, 1, JSON.stringify(hidden));
    assert.deepEqual(problems(scriptText({ more: ['# file: lib/a.sh'] }), [{ ...LIB, text: hidden }]).map(({ path }) => path), ['lib/a.sh']);
  }
  assert.equal(problems(scriptText({ body: 'echo "größe\t☃"' })).length, 0);
});

it('has no other encoding, which Python would take from a comment', () => {
  const of = (language: string, text: string) => problems(scriptText({ language, more: ['# file: lib/a.sh'] }), [{ ...LIB, text }]).map(({ path }) => path);
  for (const text of ['# -*- coding: utf-7 -*-\n', '#!x\n# vim: set fileencoding=latin-1 :\n', '\n  #coding=utf_7']) for (const language of ['python3', 'bash']) assert.deepEqual(of(language, text), ['lib/a.sh'], text);
  for (const text of ['# -*- coding: utf-8 -*-\n', '# coding=UTF8', '\n\n# coding: latin-1', 'coding = 5']) assert.deepEqual(of('python3', text), [], text);
  // A shell can hand it to Python from the middle of its own text.
  for (const name of ['raw_unicode_escape', 'unicode-escape', 'UTF_7', 'u7', 'utf7']) assert.equal(problems(scriptText({ body: `python3 - <<'X'\n# coding: ${name}\n# harmless \\u000aharm()\nX` })).length, 1, name);
  for (const text of ['# Encoding: base64', '# coding: utf-8', '# decoding: utf-75']) assert.deepEqual(problems(scriptText({ body: text })), [], text);
});

it('has a size that somebody can read, counted in bytes and over all files', () => {
  const start = scriptText({ more: ['# file: lib/a.sh'], body: '' });
  const left = MAX_SCRIPT_BYTES - Buffer.byteLength(start);
  for (const char of ['a', 'ä', '☃', '😀']) {
    const count = Math.floor(left / Buffer.byteLength(char));
    assert.deepEqual([problems(start, [{ ...LIB, text: char.repeat(count) }]).length, problems(start, [{ ...LIB, text: char.repeat(count + 1) }]).length], [0, 1], char);
  }
});

it('a new version is told by what it can do now', () => {
  const header = (more: readonly string[], changes = 'nothing') => good(scriptText({ more, changes })).header;
  const before = header(['# secret: A', '# arg: n number 1 5', '# arg: s name']);
  assert.deepEqual(whatChanged(before, before), { login: false, secrets: [], changes: null, args: [], isLonger: false });
  const now = whatChanged(before, header(['# secret: A', '# secret: B', '# arg: n number 1 500', '# arg: s name'], 'restarts nginx'));
  assert.deepEqual([now.secrets, now.changes, now.args.map(({ name }) => name)], [['B'], 'restarts nginx', ['n']]);
  assert.equal(whatChanged(header([], 'restarts nginx'), header([])).changes, null, 'less is no warning');
  assert.deepEqual([whatChanged(before, header(['# login: ssh'])).login, whatChanged(header(['# login: ssh']), before).login], [true, false]);
  assert.deepEqual([whatChanged(before, header(['# minutes: 5'])).isLonger, whatChanged(header(['# minutes: 5']), header(['# minutes: 4'])).isLonger], [true, false]);
});

it('the examples of the contract are right themselves', () => {
  const contract = readFileSync(new URL('../../../../contracts/v1/scripts.md', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  const examples = [...contract.matchAll(/^```sh\n([^]*?)^```$/gm)].map(([, text = '']) => text);
  assert.equal(examples.length, 2);
  for (const text of examples) assert.deepEqual(problems(text, text.includes('# file: lib/format.sh') ? [{ path: 'lib/format.sh', text: '' }] : []), [], text);
});
