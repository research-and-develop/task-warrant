/** State belongs to an object someone created, never to a module: two sessions in one process must not share any. */
import type { Node } from 'typescript/ast';
import { NodeFlags } from 'typescript/ast';
import * as is from 'typescript/ast/is';

import { guard } from './lib/rule.ts';

const COLLECTIONS: ReadonlySet<string> = new Set(['Map', 'Set', 'WeakMap', 'WeakSet', 'Array']);

const makesCollection = (node: Node | undefined): boolean =>
  node !== undefined && is.isNewExpression(node) && is.isIdentifier(node.expression) && COLLECTIONS.has(node.expression.text);

const isReadonly = (type: Node | undefined): boolean =>
  type !== undefined && is.isTypeReferenceNode(type) && is.isIdentifier(type.typeName) && type.typeName.text.startsWith('Readonly');

const isMutable = (statement: Node): boolean =>
  is.isVariableStatement(statement) &&
  ((statement.declarationList.flags & NodeFlags.Const) === 0 ||
    statement.declarationList.declarations.some((entry) => makesCollection(entry.initializer) && !isReadonly(entry.type)));

guard({
  name: 'no mutable state at module level',
  files: ['src/**/*.ts'],
  find: (file) => file.source.statements.filter(isMutable),
  advice: 'create it inside a function or class; type a fixed lookup table as ReadonlySet or ReadonlyMap',
  bad: ['let count = 0;', 'export var x = 1;', 'const jobs = new Map();', 'const seen: Set<string> = new Set();'],
  good: ['const f = () => { let i = 0; return i; };', 'const NAMES: ReadonlySet<string> = new Set();', 'const limit = 5;'],
});
