/**
 * A cast can turn unchecked input into a trusted type, so src/ has none: a
 * value gets its type from the check that proves it. `as const` and
 * `satisfies` assert nothing and are fine.
 */
import type { Node } from 'typescript/ast';
import { SyntaxKind } from 'typescript/ast';
import * as is from 'typescript/ast/is';

import { guard } from './lib/rule.ts';
import type { ParsedFile } from './lib/syntax.ts';

const isConst = (type: Node): boolean => is.isTypeReferenceNode(type) && is.isIdentifier(type.typeName) && type.typeName.text === 'const';

const isUnproven = (node: Node): boolean =>
  (is.isAsExpression(node) && !isConst(node.type)) ||
  is.isTypeAssertion(node) ||
  is.isNonNullExpression(node) ||
  node.kind === SyntaxKind.AnyKeyword;

guard({
  name: 'src/ has no casts, no non-null assertions and no any',
  files: ['src/**/*.ts'],
  find: (file) => file.nodes.filter(isUnproven),
  advice: 'narrow the value with a check, or parse it',
  bad: ['const a = b as Grant;', 'const a = <Grant>b;', 'const a = b!;', 'let a: any;', 'const a = b as unknown as Grant;'],
  good: ['const a = { b: 1 } as const;', 'const a = { b: 1 } satisfies Grant;', '// as any'],
});

const suppression = (file: ParsedFile): Node[] => (/@ts-(?:ignore|nocheck)\b/.test(file.text) ? [file.source] : []);

guard({
  name: 'no type error is silenced',
  files: ['src/**/*.ts', 'tests/unit/**/*.ts', 'tests/integration/**/*.ts', 'scripts/**/*.ts'],
  find: suppression,
  advice: 'fix the type; in a test of the types themselves use @ts-expect-error',
  bad: ['// @ts-ignore\nconst a = 1;', '// @ts-nocheck'],
  good: ['// @ts-expect-error: a string is not a target\nrun(1);'],
});
