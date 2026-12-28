/** docs/README.md lists every document as it is now. It is generated, so nobody has to remember to edit it. */
import assert from 'node:assert/strict';
import { it } from 'node:test';

import { renderDocsIndex } from '../../scripts/lib/docs-index.ts';
import { readText, repoFiles } from './lib/files.ts';
import { DOCS_INDEX } from './lib/markdown.ts';

it('the index is up to date', () => {
  const documents = repoFiles(['docs/**/*.md', 'contracts/**/*.md']).filter(({ path }) => path !== DOCS_INDEX);
  assert.equal(readText(DOCS_INDEX), renderDocsIndex(documents), 'run "npm run docs:index"');
});

it('the generator sorts by urgency, then newest first, and leaves nothing out', () => {
  const plan = (id: string, status: string, created: string) => ({
    path: `docs/plans/202612/${id}.md`,
    text: `---\ntype: plan\ntitle: ${id} | x\nstatus: ${status}\ncreated: ${created}\nupdated: 2026-12-28\nscope: [a, b]\nrelated: []\n---\n`,
  });
  const documents = [plan('p1', 'complete', '2026-12-01'), plan('p2', 'draft', '2026-12-02'), plan('p3', 'complete', '2026-12-03'), plan('p4', 'active', '2026-12-01'), { path: 'contracts/v1/x.md', text: '# Contract `x`\n' }];
  const text = renderDocsIndex(documents);
  assert.deepEqual([...text.matchAll(/^\| \w+ \| \[(p\d)/gm)].map((match) => match[1]), ['p4', 'p2', 'p3', 'p1']);
  assert.ok(text.includes('| active | [p4 \\| x](plans/202612/p4.md) | a, b | 2026-12-28 |'));
  assert.ok(text.includes('| [Contract x](../contracts/v1/x.md) |'));
  assert.match(text, /## Audits\n\nNone yet\./);
  assert.equal(renderDocsIndex([...documents].reverse()), text);
});
