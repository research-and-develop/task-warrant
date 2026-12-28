/**
 * TypeScript syntax for the guards, from the compiler's own parser: a banned
 * word in a comment or a string is never mistaken for code.
 */
import { after } from 'node:test';
import type { Node, SourceFile } from 'typescript/ast';
import * as is from 'typescript/ast/is';
import { API } from 'typescript/sync';

import type { RepoFile } from './files.ts';

const api = new API();
after(() => {
  api.close();
});

export interface ParsedFile extends RepoFile {
  readonly source: SourceFile;
  /** Every node of the file, parents first. */
  readonly nodes: readonly Node[];
}

export function parse(file: RepoFile): ParsedFile {
  const { sourceFile } = api.createSourceFile(file.path, file.text);
  const nodes: Node[] = [];
  const visit = (node: Node): void => {
    nodes.push(node);
    node.forEachChild((child) => {
      visit(child);
    });
  };
  visit(sourceFile);
  return { ...file, source: sourceFile, nodes };
}

export const lineOf = (file: ParsedFile, node: Node): number =>
  file.source.getLineAndCharacterOfPosition(node.getStart(file.source)).line + 1;

/** Identifiers with one of these names, wherever they stand: `x`, `a.x`, `{ x }`, `a['x']`. */
export const named = (file: ParsedFile, names: ReadonlySet<string>): Node[] =>
  file.nodes.filter((node) => {
    if (is.isIdentifier(node)) return names.has(node.text);
    return is.isElementAccessExpression(node) && is.isStringLiteral(node.argumentExpression) && names.has(node.argumentExpression.text);
  });

export interface ModuleReference {
  readonly node: Node;
  readonly specifier: string | null;
}

/** Everything the file imports or re-exports, type-only imports included. `null` is a specifier that isn't a plain string. */
export function moduleReferences(file: ParsedFile): ModuleReference[] {
  return file.nodes.flatMap((node): ModuleReference[] => {
    if (is.isImportDeclaration(node)) return [{ node, specifier: literal(node.moduleSpecifier) }];
    if (is.isExportDeclaration(node)) return node.moduleSpecifier === undefined ? [] : [{ node, specifier: literal(node.moduleSpecifier) }];
    if (is.isImportTypeNode(node)) return [{ node, specifier: is.isLiteralTypeNode(node.argument) ? literal(node.argument.literal) : null }];
    if (is.isCallExpression(node) && is.isImportExpression(node.expression)) return [{ node, specifier: literal(node.arguments[0]) }];
    return [];
  });
}

const literal = (node: Node | undefined): string | null => (node !== undefined && is.isStringLiteral(node) ? node.text : null);
