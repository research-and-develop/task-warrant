/** Small modules: over budget means split the file or the function, never raise the number. */
import assert from 'node:assert/strict';
import { it } from 'node:test';
import type { Node } from 'typescript/ast';
import * as is from 'typescript/ast/is';

import { repoFiles } from './lib/files.ts';
import { guard } from './lib/rule.ts';
import type { ParsedFile } from './lib/syntax.ts';

const MAX_SOURCE_LINES = 250;
const MAX_TEST_LINES = 400;
const MAX_FUNCTION_LINES = 60;

const lines = (text: string): number => text.trimEnd().split('\n').length;

it('files stay within their line budget', () => {
  const over = (globs: string[], max: number) =>
    repoFiles(globs).filter((file) => lines(file.text) > max).map((file) => `${file.path}: ${lines(file.text)} lines, at most ${max}`);
  assert.deepEqual(over(['src/**/*.ts', 'scripts/**/*.ts'], MAX_SOURCE_LINES), []);
  assert.deepEqual(over(['tests/**/*.ts'], MAX_TEST_LINES), []);
});

const isLong = (file: ParsedFile, node: Node): boolean =>
  is.isFunctionLikeDeclaration(node) && lines(file.text.slice(node.getStart(file.source), node.end)) > MAX_FUNCTION_LINES;

const functionOf = (count: number) => `function f() {\n${'  g();\n'.repeat(count - 2)}}`;

guard({
  name: `no function is longer than ${MAX_FUNCTION_LINES} lines`,
  files: ['src/**/*.ts', 'scripts/**/*.ts'],
  find: (file) => file.nodes.filter((node) => isLong(file, node)),
  advice: 'split it by what it does',
  bad: [functionOf(MAX_FUNCTION_LINES + 1)],
  good: [functionOf(MAX_FUNCTION_LINES)],
});
