/** Nothing is forgotten: untracked source files, tests that never run, guards nobody documented, contracts that drifted. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { globSync } from 'node:fs';
import path from 'node:path';
import { it } from 'node:test';

import { EXIT } from '../../src/cli/exit-code.ts';
import { readText, ROOT } from './lib/files.ts';

const glob = (pattern: string): string[] => globSync(pattern, { cwd: ROOT }).map((file) => file.split(path.sep).join('/')).sort();

it('.gitignore hides no file in a source folder', () => {
  const folders = ['src', 'tests', 'scripts', 'contracts', 'docs', '.agents'];
  const hidden = execFileSync('git', ['ls-files', '--others', '--ignored', '--exclude-standard', '--', ...folders], { cwd: ROOT, encoding: 'utf8' });
  assert.deepEqual(hidden.split('\n').filter((file) => file !== '' && !file.includes('/tmp/')), [], 'add a "!" line to .gitignore');
});

it('test files live in tests/, in a suite that scripts/test.ts runs', () => {
  assert.deepEqual(glob('{src,scripts}/**/*.test.ts'), []);
  assert.deepEqual(glob('tests/**/*.test.ts').filter((file) => !/^tests\/(?:guards|unit|integration)\//.test(file)), []);
});

it('docs/development.md lists every guard, and only guards that exist', () => {
  const section = /^## Guards$([\s\S]*?)^## /m.exec(readText('docs/development.md'))?.[1] ?? '';
  const listed = [...section.matchAll(/^\| `([a-z-]+)` \|/gm)].map((match) => match[1]).sort();
  assert.deepEqual(listed, glob('tests/guards/*.test.ts').map((file) => path.basename(file, '.test.ts')));
});

it('contracts/v1/cli.md lists the exit codes the CLI has', () => {
  const listed = [...readText('contracts/v1/cli.md').matchAll(/^\| (\d+) \|/gm)].map((match) => Number(match[1]));
  assert.deepEqual(listed, Object.values(EXIT));
});
