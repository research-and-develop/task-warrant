import assert from 'node:assert/strict';
import { it } from 'node:test';

import type { CliCommand } from '../../../src/cli/command.ts';
import { COMMANDS } from '../../../src/cli/commands/index.ts';
import { main } from '../../../src/cli/main.ts';
import { bufferIo, printing } from './buffer-io.ts';

/** The outside behaviour is covered by contracts/v1/cli.md; these are the cases no real command can show. */
const command = (run: CliCommand['run']): CliCommand => ({ name: 'sample', summary: 'a sample', options: {}, run });

it('an unexpected error becomes INTERNAL, without its text', async () => {
  const io = bufferIo();
  const failing = command(() => {
    throw new Error('password=hunter2');
  });
  assert.equal(await main(['sample'], printing(io), [failing]), 1);
  assert.deepEqual(io.stderr, ['twarrant sample: INTERNAL: unexpected error']);
  assert.deepEqual(io.stdout, []);
});

it('a rejected promise is caught the same way', async () => {
  const io = bufferIo();
  assert.equal(await main(['sample'], printing(io), [command(() => Promise.reject(new Error('secret')))]), 1);
  assert.deepEqual(io.stderr, ['twarrant sample: INTERNAL: unexpected error']);
});

it("a command's own exit code is passed on", async () => {
  assert.equal(await main(['sample'], printing(bufferIo()), [command(() => 1)]), 1);
});

it('asking for help never runs the command', async () => {
  let ran = false;
  const sample = command(() => {
    ran = true;
    return 0;
  });
  assert.equal(await main(['sample', '-h'], printing(bufferIo()), [sample]), 0);
  assert.equal(ran, false);
});

it('command names are unique', () => {
  assert.equal(new Set(COMMANDS.map(({ name }) => name)).size, COMMANDS.length);
});
