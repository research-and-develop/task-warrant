import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Node } from 'typescript/ast';

import { type RepoFile, repoFiles } from './files.ts';
import { lineOf, type ParsedFile, parse } from './syntax.ts';

export interface SyntaxRule {
  /** What must hold, as a sentence. */
  readonly name: string;
  readonly files: readonly string[];
  /** The nodes that break the rule. */
  readonly find: (file: ParsedFile) => readonly Node[];
  /** What to do instead: the failure message. */
  readonly advice: string;
  /** Files that may break it, with the reason. An entry that is no longer needed fails. */
  readonly except?: Readonly<Record<string, string>>;
  /** Code the rule must catch, one violation or more in each. */
  readonly bad: readonly (string | RepoFile)[];
  /** Code it must leave alone. */
  readonly good: readonly (string | RepoFile)[];
}

/** Registers a guard over the syntax tree, with the proof that the guard itself works. */
export function guard(rule: SyntaxRule): void {
  const except = rule.except ?? {};
  const count = (sample: string | RepoFile) =>
    rule.find(parse(typeof sample === 'string' ? { path: 'src/core/sample.ts', text: sample } : sample)).length;

  describe(rule.name, () => {
    it('holds in the repository', () => {
      const found = repoFiles(rule.files)
        .filter((file) => !(file.path in except))
        .flatMap((file) => describeNodes(parse(file), rule.find));
      assert.deepEqual(found, [], rule.advice + '\n' + found.join('\n'));
    });

    it('catches every bad sample and no good one', () => {
      assert.deepEqual(rule.bad.filter((sample) => count(sample) === 0), [], 'not caught');
      assert.deepEqual(rule.good.filter((sample) => count(sample) > 0), [], 'caught by mistake');
    });

    if (rule.except !== undefined) {
      it('has no exception that is no longer needed', () => {
        const files = repoFiles(Object.keys(except));
        assert.deepEqual(files.filter((file) => rule.find(parse(file)).length === 0).map((file) => file.path), []);
      });
    }
  });
}

const describeNodes = (file: ParsedFile, find: SyntaxRule['find']): string[] =>
  find(file).map((node) => {
    const line = lineOf(file, node);
    return `${file.path}:${line}  ${(file.text.split('\n')[line - 1] ?? '').trim()}`;
  });
