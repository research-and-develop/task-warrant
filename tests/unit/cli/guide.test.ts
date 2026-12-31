import assert from 'node:assert/strict';
import { it } from 'node:test';

import { EXAMPLE, guide, LOGIN_EXAMPLE, SUDO_LINE } from '../../../src/cli/guide.ts';
import { main } from '../../../src/cli/main.ts';
import { argumentsOf } from '../../../src/core/scripts/arguments.ts';
import { KEYS, LANGUAGES, readHeader } from '../../../src/core/scripts/header.ts';
import { readScript } from '../../../src/core/scripts/script.ts';
import { startSshServer } from '../../lib/ssh/server.ts';
import { keyOf, lineOf, newKey } from '../../../src/ssh/index.ts';
import { KIND } from '../runner/ssh-here.ts';
import { place, scriptOf } from '../runner/support.ts';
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

it('the example for a server gets there, and a password goes through the input only', async (t) => {
  const inputs: string[] = [];
  const ssh = await startSshServer(KIND, { run: async (command, input) => { if (command.includes('-S')) inputs.push(await input); return { code: 0, out: 'active\n' }; } });
  t.after(() => ssh.close());
  const key = keyOf(newKey());
  assert.ok(key !== null);
  ssh.keys.add(lineOf(key));
  const login = { user: 'deploy', address: '127.0.0.1', port: ssh.port, identity: ssh.identity, isOld: KIND === 'old', key };
  const read = readScript({ text: `${LOGIN_EXAMPLE}\n`, files: [] });
  assert.ok(read.ok, JSON.stringify(read));
  const ran = await place().run(read.script, { login, args: { service: 'nginx' } });
  assert.ok(ran.ended === 'by_itself' && ran.exitCode === 0 && ran.output === 'active\n', JSON.stringify(ran));
  const asks = scriptOf(SUDO_LINE.replace('<command>', 'id'), { more: ['# login: ssh', '# secret: SUDO_PASSWORD'] });
  assert.equal((await place().run(asks, { login, secretOf: () => 'geheim-geheim' })).ended, 'by_itself');
  assert.deepEqual([ssh.commands, inputs], [["sudo -n timeout 60 systemctl restart 'nginx' && systemctl is-active 'nginx'", 'sudo -S -p "" timeout 60 id'], ['geheim-geheim\n']]);
  for (const part of [SUDO_LINE, ...LOGIN_EXAMPLE.split('\n')]) assert.ok(text.includes(part), part);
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
  assert.ok(lines.length <= 130 && lines.every((line) => line.length <= 120), lines.find((line) => line.length > 120));
  const io = bufferIo();
  assert.equal(await main(['help', 'scripts'], printing(io)), 0);
  assert.ok(io.stdout.some((line) => /^ {3}node .+ trust <file or folder>$/.test(line)));
  assert.deepEqual(io.stderr, []);
});
