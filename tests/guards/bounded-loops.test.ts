/** Every loop has a condition that can end it: a hung service can't be locked. */
import type { Node } from 'typescript/ast';
import { SyntaxKind } from 'typescript/ast';
import * as is from 'typescript/ast/is';

import { guard } from './lib/rule.ts';

const alwaysTrue = (node: Node): boolean => node.kind === SyntaxKind.TrueKeyword || (is.isNumericLiteral(node) && node.text !== '0');

const isUnbounded = (node: Node): boolean =>
  ((is.isWhileStatement(node) || is.isDoStatement(node)) && alwaysTrue(node.expression)) ||
  (is.isForStatement(node) && (node.condition === undefined || alwaysTrue(node.condition)));

guard({
  name: 'every loop has an end condition',
  files: ['src/**/*.ts', 'scripts/**/*.ts'],
  find: (file) => file.nodes.filter(isUnbounded),
  advice: 'give the loop a condition, and a cap if it searches or waits',
  bad: ['while (true) {}', 'while (1) {}', 'for (;;) {}', 'for (let i = 0; ; i++) {}', 'do {} while (true);'],
  good: ['while (i < n) {}', 'for (let i = 0; i < n; i++) {}', 'for (const x of xs) {}', "log('while (true)');"],
});
