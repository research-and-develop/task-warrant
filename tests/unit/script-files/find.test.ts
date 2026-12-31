import assert from 'node:assert/strict';
import { mkdirSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

import { MAX_SCRIPT_BYTES } from '../../../src/core/scripts/script.ts';
import { findScripts, NoScripts } from '../../../src/script-files/index.ts';
import { scriptText } from '../core/scripts/support.ts';
import { temporaryFolder } from '../local/support.ts';

const LIB = ['# file: lib/a.sh'];

/** A repository with these files. */
function repository(files: Readonly<Record<string, string | Uint8Array>>): string {
  const place = path.join(temporaryFolder().path, 'repository');
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(place, name)), { recursive: true });
    writeFileSync(path.join(place, name), text);
  }
  return place;
}

const problemsOf = (place: string) => findScripts(place).found.flatMap(({ read }) => (read.ok ? [] : read.problems));

describe('scripts in a repository', () => {
  it('are found below a folder, in the same order each time, and others are only counted', () => {
    const place = repository({
      'b/two.sh': scriptText({ name: 'two' }), 'a.sh': scriptText({ name: 'one' }), 'silent.sh': '#!/bin/bash\necho\n', 'README.md': '# twarrant: no', 'data.bin': new Uint8Array([0, 255]),
      '.git/hook': scriptText({ name: 'hook' }), 'node_modules/x/y.sh': scriptText({ name: 'theirs' }),
    });
    const { found, silent } = findScripts(place);
    assert.deepEqual(found.map(({ read }) => read.ok && read.script.header.name), ['one', 'two']);
    assert.deepEqual(silent.map((file) => path.basename(file)), ['silent.sh']);
  });

  it('in another encoding are wrong too, when they are meant for us', () => {
    const utf16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(scriptText({ name: 'a' }), 'utf16le')]);
    const place = repository({ 'a.sh': utf16, 'b.sh': Buffer.from(scriptText({ name: 'b', body: 'echo ö' }), 'latin1'), 'other.sh': Buffer.from('echo ö', 'latin1'), 'text.txt': utf16 });
    assert.deepEqual(findScripts(place).found.map((one) => [path.basename(one.place), one.read.ok]), [['a.sh', false], ['b.sh', false]]);
  });

  it('that are meant for us but don\'t say it in the right way are wrong, instead of not being seen', () => {
    const block = '/**\r\n * twarrant: hello-world\r\n */\r\nconsole.log(1);';
    const place = repository({
      'a.js': block, 'b.sh': '#!/bin/bash\n#twarrant: b\n', 'c.py': '"""\ntwarrant: c\n"""\n', 'd': '#!/usr/bin/env node\n/* twarrant: d */\n', 'e.sh': scriptText({ name: 'e' }),
      'late.js': `${'\n'.repeat(30)}// twarrant: x`, 'other.js': 'const twarrant = 1;', 'README.md': block, 'notes.txt': '# twarrant: x',
    });
    const { found, silent } = findScripts(place);
    assert.deepEqual(found.map(({ place: at, read }) => [path.basename(at), read.ok ? 'good' : read.problems.map(({ line }) => line)]), [['a.js', [1, 2]], ['b.sh', [2]], ['c.py', [1, 2]], ['d', [2]], ['e.sh', 'good']]);
    assert.deepEqual(silent, []);
  });

  it('come with their files, and with the time of the last change in any of them', () => {
    const place = repository({ 'a.sh': scriptText({ more: LIB }), 'lib/a.sh': 'echo a\n' });
    utimesSync(path.join(place, 'a.sh'), 1_000, 1_000);
    utimesSync(path.join(place, 'lib/a.sh'), 2_000, 2_000);
    const [one] = findScripts(path.join(place, 'a.sh')).found;
    assert.ok(one?.read.ok);
    assert.deepEqual([one.read.script.files, Number(one.modified)], [[{ path: 'lib/a.sh', text: 'echo a\n' }], 2_000_000]);
  });

  it('that name a file which isn\'t there, or is a folder, or no text, are wrong', () => {
    const script = scriptText({ more: LIB });
    for (const files of [{}, { 'lib/a.sh/x': '' }, { 'lib/a.sh': new Uint8Array([255]) }] as const) {
      const place = repository({ 'a.sh': script, ...files });
      assert.deepEqual(problemsOf(path.join(place, 'a.sh')).map((problem) => problem.path), ['lib/a.sh']);
    }
  });

  it('don\'t reach out of their folder through a link', (t) => {
    const outside = repository({ 'a.sh': 'the secret\n' });
    const place = repository({ 'a.sh': scriptText({ more: LIB }), 'sub/b.sh': scriptText({ name: 'b' }) });
    // A junction, because Windows lets everybody make one.
    symlinkSync(outside, path.join(place, 'lib'), 'junction');
    symlinkSync(place, path.join(place, 'sub/again'), 'junction');
    const { found } = findScripts(place);
    assert.deepEqual(found.map(({ read }) => read.ok), [false, true], 'and a circle has an end');
    t.diagnostic(String(found.length));
  });

  it('that are too long are wrong, and nothing endless is read', () => {
    const start = scriptText({ body: '' });
    const place = repository({ 'a.sh': `${start}${'a'.repeat(MAX_SCRIPT_BYTES)}`, 'b.sh': `${start}${'ä\n'.repeat(5 * MAX_SCRIPT_BYTES)}` });
    assert.deepEqual(problemsOf(place).map(({ expected }) => expected), Array(2).fill('at most 100 KiB for the script and its files together'));
  });

  it('are asked for by a file that must be one', () => {
    const place = repository({ 'notes.txt': 'hello', 'bytes': new Uint8Array([255]) });
    assert.deepEqual(problemsOf(path.join(place, 'notes.txt')).map(({ line }) => line), [1, 2]);
    assert.equal(problemsOf(path.join(place, 'bytes')).length, 1);
    assert.throws(() => findScripts(path.join(place, 'gone')), NoScripts);
    assert.deepEqual(findScripts(place), { found: [], silent: [] });
  });
});
