/** Text that a person copies or reads: it works where it is pasted, and lines up. */
import assert from 'node:assert/strict';
import { it } from 'node:test';

import { main } from '../../../src/cli/main.ts';
import { ownCommand, serverCommand } from '../../../src/cli/own-command.ts';
import { wrapped } from '../../../src/cli/wrapped.ts';
import { temporaryFolder } from '../local/support.ts';
import { bufferIo, printing } from './buffer-io.ts';

const twarrant = async (...args: string[]) => {
  const io = bufferIo();
  assert.equal(await main(args, printing(io)), 0, io.stderr.join('\n'));
  return io.stdout;
};

it('is typed with the path until it is installed, and the same in every shell', () => {
  const options = {};
  assert.equal(ownCommand({ script: 'C:\\my tools\\dist\\cli\\index.js', options }, 'lock'), 'node "C:/my tools/dist/cli/index.js" lock');
  assert.equal(ownCommand({ script: '/home/it\'s $HOME/index.js', options }, 'lock'), 'node \'/home/it\'\\\'\'s $HOME/index.js\' lock');
  const installed = { script: 'C:\\npm\\node_modules\\taskwarrant\\dist\\cli\\index.js', options: { data: 'D:/my data' } };
  assert.equal(ownCommand(installed, 'unlock --all'), 'twarrant unlock --all --data "D:/my data"');
  assert.equal(serverCommand(installed, 'a'), 'node "C:/npm/node_modules/taskwarrant/dist/cli/index.js" mcp --client a --data "D:/my data"');
});

it('a new key says how to connect that agent, each command alone on its line', async () => {
  const { path } = temporaryFolder();
  const own = (lines: readonly string[]) => lines.filter((line) => /^ {3}\S.*index\.js/.test(line)).map((line) => line.replace(/ --data .*/, '').trim());
  const node = 'node \'/opt/task warrant/dist/cli/index.js\'';
  const claude = await twarrant('clients', 'add', 'claude', '--data', path);
  assert.deepEqual(own(claude), [`claude mcp add --scope user taskwarrant-demo -- ${node} mcp --client claude`, `${node} unlock claude`]);
  assert.doesNotMatch(claude.join('\n'), /Codex/);
  const other = own(await twarrant('clients', 'add', 'helper', '--data', path));
  assert.deepEqual(other.map((line) => line.split(' ')[0]), ['claude', 'codex', 'node', 'node']);
});

it('no line of the help is wider than a small window', async () => {
  for (const line of await twarrant('--help')) assert.ok(line.length <= 80, line);
});

it('long lines break between words, below the text and not below the label', () => {
  assert.deepEqual(wrapped('short', 10), ['short']);
  assert.deepEqual(wrapped('one two three four', 9), ['one two', 'three', 'four']);
  assert.deepEqual(wrapped('Opens for  a, bb, ccc, d', 22), ['Opens for  a, bb, ccc,', '           d']);
  assert.deepEqual(wrapped('A very long label  text that goes on', 20), ['A very long label', 'text that goes on']);
  assert.deepEqual(wrapped('a-word-that-fits-nowhere b', 5), ['a-word-that-fits-nowhere', 'b']);
});
