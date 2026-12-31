import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { isFilePath, LANGUAGES, PLAIN_NAME, readHeader } from '../../../../src/core/scripts/header.ts';
import { headerOf } from '../../../../src/core/scripts/script.ts';
import { scriptText } from './support.ts';

interface Case {
  readonly case: string;
  readonly script: readonly string[];
  readonly is?: object;
  readonly wrong?: readonly number[];
}
const { cases } = JSON.parse(readFileSync(new URL('../../../fixtures/v1/scripts.json', import.meta.url), 'utf8')) as { cases: readonly Case[] };

describe('the first lines of a script', () => {
  for (const { case: name, script, is, wrong } of cases) {
    it(name, () => {
      const read = headerOf(script.map((line) => `${line}\n`).join(''));
      if (!read.ok) assert.deepEqual(read.problems.map(({ line }) => line), wrong);
      else {
        const { args, ...rest } = read.header;
        assert.deepEqual({ ...rest, arguments: args }, is);
      }
    });
  }

  it('that don\'t say anything to us are no mistake', () => {
    for (const text of ['', '\n', 'echo', '#!/bin/bash\necho', '#!/bin/bash\n\n# twarrant: a', '#!/bin/bash\n# Twarrant: a']) assert.equal(readHeader(text), null, text);
  });

  it('never throw, whatever is in them, and a mistake never repeats what was found', () => {
    const pieces = ['#', '//', ' ', ': ', 'twarrant', 'about', 'changes', 'secret', 'arg', 'file', 'nothing', 'a', 'name', 'number', 'one-of', '1', '\n', '\n# ', '\r', '\u{0}', '\u{202e}', 'GEHEIM', '#!/bin/bash\n', '\u{d800}'];
    let read = 0;
    for (let round = 0; round < 20_000; round++) {
      const text = Array.from({ length: round % 40 }, () => pieces[Math.floor(Math.random() * pieces.length)]).join('');
      const found = readHeader(round % 2 === 0 ? text : `#!/bin/bash\n# twarrant: a\n# ${text}`);
      if (found === null) continue;
      read++;
      if (!found.ok) assert.ok(!JSON.stringify(found.mistakes).includes('GEHEIM'));
    }
    assert.ok(read > 1_000, 'some of them are ours');
  });

  it('take at most twenty of each', () => {
    const lines = (count: number) => Array.from({ length: count }, (_, at) => [`# secret: S${at}`, `# arg: a${at} name`, `# file: f${at}`]).flat();
    assert.ok(readHeader(scriptText({ more: lines(20) }))?.ok);
    const read = readHeader(scriptText({ more: lines(21) }));
    assert.ok(read !== null && !read.ok);
    assert.deepEqual(read.mistakes.map(({ expected }) => expected), Array(3).fill('at most 20 of these'));
  });

  it('name every language that they may name', () => {
    for (const language of LANGUAGES) assert.ok(readHeader(scriptText({ language })) !== null, language);
  });
});

describe('a plain name', () => {
  it('means nothing to Bash, even where a script is careless with it', () => {
    const chars = Array.from({ length: 95 }, (_, at) => String.fromCharCode(32 + at));
    const names = chars.flatMap((one) => [one, `a${one}`, `a${one}b`, `${one}${one}`]).filter((name) => PLAIN_NAME.test(name));
    assert.ok(names.length > 150);
    // Unquoted, evaluated, and as an argument of a program that takes options.
    const script = 'for name in "$@"; do\n  set -- $name; [ "$#" = 1 ] && [ "$1" = "$name" ] || echo "split: $name"\n  eval "got=$name"; [ "$got" = "$name" ] || echo "evaluated: $name"\n  case "$name" in -*) echo "option: $name";; esac\ndone; echo end\n';
    const { stdout, stderr } = spawnSync('bash', ['-c', script, 'x', ...names], { encoding: 'utf8' });
    assert.deepEqual([stdout.trim(), stderr], ['end', '']);
  });

  it('is never empty, an option, a path, an address or a line', () => {
    for (const text of ['', '-a', '.a', '..', 'a/b', 'a\\b', 'a:b', 'a@b', 'a b', 'a\n', 'a\u{0}', '$a', 'a;b', 'a*', '~', 'ä', 'a'.repeat(101), 'evil.example.com', '134744072', '0x7f000001', '-1']) assert.ok(!PLAIN_NAME.test(text), JSON.stringify(text));
  });
});

it('a path of a file stays below the script', () => {
  for (const path of ['a', 'lib/format.sh', 'a.b.c', '_x/Y-1']) assert.ok(isFilePath(path), path);
  for (const path of ['', '/', 'a/', '/a', '..', 'a/..', '-a', 'a:b', 'CON', 'Aux.txt', 'lpt9', 'ä', `${'a/'.repeat(100)}a`]) assert.ok(!isFilePath(path), path);
});
