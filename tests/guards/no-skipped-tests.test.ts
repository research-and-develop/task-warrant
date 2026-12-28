/** No test is skipped, focused or left as a to-do. scripts/test.ts checks the same while the tests run. */
import type { Node } from 'typescript/ast';
import * as is from 'typescript/ast/is';

import { guard } from './lib/rule.ts';

const SKIPS: ReadonlySet<string> = new Set(['skip', 'only', 'todo']);
const TESTS: ReadonlySet<string> = new Set(['it', 'test', 'describe', 'suite', 't', 'context']);

const isTestObject = (node: Node): boolean => is.isIdentifier(node) && TESTS.has(node.text);

const isSkip = (node: Node): boolean => {
  if (is.isPropertyAccessExpression(node)) return isTestObject(node.expression) && SKIPS.has(node.name.text);
  if (!is.isCallExpression(node) || !isTestObject(node.expression)) return false;
  return node.arguments.some(
    (argument) =>
      is.isObjectLiteralExpression(argument) &&
      argument.properties.some((property) => 'name' in property && is.isIdentifier(property.name) && SKIPS.has(property.name.text)),
  );
};

guard({
  name: 'no skipped, focused or to-do tests',
  files: ['tests/**/*.test.ts'],
  find: (file) => file.nodes.filter(isSkip),
  advice: 'fix the code or remove the test',
  bad: ["it.skip('a', f);", "describe.only('a', f);", "test.todo('a');", "it('a', { skip: true }, f);", "it('a', (t) => { t.skip(); });"],
  good: ["it('a', f);", "it('a', { timeout: 5 }, f);", "words.skip(1);", "// it.skip('a')"],
});
