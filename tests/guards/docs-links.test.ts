/** Every relative link in the docs, the contracts and the skills leads somewhere, down to the heading. */
import assert from 'node:assert/strict';
import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { it } from 'node:test';

import { readText, ROOT } from './lib/files.ts';
import { anchors, links, markdownFiles } from './lib/markdown.ts';

function problem(from: string, target: string): string | null {
  if (/^(?:https?|mailto):/.test(target)) return null;
  const [file = '', anchor] = target.split('#');
  const resolved = file === '' ? from : path.posix.join(path.posix.dirname(from), file);
  if (resolved.startsWith('..') || !existsSync(path.join(ROOT, resolved))) return `${from}: ${target} does not exist`;
  if (anchor === undefined) return null;
  if (statSync(path.join(ROOT, resolved)).isDirectory()) return `${from}: ${target} is a folder and has no headings`;
  return anchors(readText(resolved)).has(anchor) ? null : `${from}: ${target} has no such heading`;
}

it('every relative link and anchor resolves', () => {
  const broken = markdownFiles().flatMap((file) => links(file.text).map((target) => problem(file.path, target)).filter((text) => text !== null));
  assert.deepEqual(broken, []);
});

it('the check itself works', () => {
  assert.deepEqual(links('[a](x.md) `[b](y.md)`\n```\n[c](z.md)\n```\n[d](#e)'), ['x.md', '#e']);
  assert.deepEqual([...anchors('# A `b`: c & d\n## Twice\n## Twice\n```\n# no\n```')], ['a-b-c--d', 'twice', 'twice-1']);
  assert.match(problem('docs/design.md', 'missing.md') ?? '', /does not exist/);
  assert.match(problem('docs/design.md', '#no-such-heading') ?? '', /no such heading/);
});
