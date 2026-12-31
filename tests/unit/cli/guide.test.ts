import assert from 'node:assert/strict';
import { it } from 'node:test';

import { EXAMPLE, guide } from '../../../src/cli/guide.ts';
import { main } from '../../../src/cli/main.ts';
import { argumentsOf } from '../../../src/core/scripts/arguments.ts';
import { KEYS, LANGUAGES, readHeader } from '../../../src/core/scripts/header.ts';
import { readScript } from '../../../src/core/scripts/script.ts';
import { place } from '../runner/support.ts';
import { bufferIo, printing } from './buffer-io.ts';

const lines = guide((args) => `twarrant ${args}`);
const text = lines.join('\n');

it('the example is right, does what it says, and stands in the guide as it is', async () => {
  const read = readScript({ text: `${EXAMPLE}\n`, files: [] });
  assert.ok(read.ok, JSON.stringify(read));
  const args = argumentsOf(read.script.header).parse({ limit: 1 });
  assert.ok(args.ok);
  const ran = await place().run(read.script, { args: args.value });
  assert.ok(ran.ended === 'by_itself' && ran.exitCode === 0, JSON.stringify(ran));
  assert.match(ran.output, /^Disks from 1 % on:\n(?:.*\d+% .*\n)*$/);
  const shown = lines.map((line) => line.replace(/^ {3}/, '')).join('\n');
  assert.ok(shown.includes(EXAMPLE));
});

it('names every key and every language, and what it says of arguments counts', () => {
  for (const key of KEYS) assert.match(text, new RegExp(`^ {3}${key} +\\S`, 'm'), key);
  for (const language of LANGUAGES) assert.ok(text.includes(language), language);
  const said = lines.flatMap((line) => /^ +(arg: \S+ .*?) {3,}/.exec(line)?.[1] ?? []);
  assert.equal(said.length, 3);
  const header = readHeader(['#!/bin/sh', '# twarrant: x', '# about: x', '# changes: nothing', ...said.map((line) => `# ${line}`), ''].join('\n'));
  assert.ok(header?.ok === true, JSON.stringify(header));
  assert.deepEqual(header.header.args.map(({ kind }) => kind), ['number', 'one-of', 'name']);
});

it('is short enough to be read, and gives commands that can be copied', async () => {
  assert.ok(lines.length <= 120 && lines.every((line) => line.length <= 120), lines.find((line) => line.length > 120));
  const io = bufferIo();
  assert.equal(await main(['help', 'scripts'], printing(io)), 0);
  assert.ok(io.stdout.some((line) => /^ {3}node .+ trust <file or folder>$/.test(line)));
  assert.deepEqual(io.stderr, []);
});
