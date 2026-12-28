/** Plans, audits and reference docs are named, filed and labelled as docs/wiki-conventions.md says. */
import assert from 'node:assert/strict';
import { it } from 'node:test';

import { frontmatter } from '../../scripts/lib/frontmatter.ts';
import { documentIds, documents } from './lib/markdown.ts';

const STATUS: Readonly<Record<string, readonly string[]>> = {
  plan: ['draft', 'active', 'blocked', 'complete', 'superseded'],
  audit: ['open', 'resolved', 'superseded'],
};
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DATED_PATH = /^docs\/(plan|audit)s\/(\d{6})\/\1-(\d{8})-[a-z0-9]+(?:-[a-z0-9]+)*\.md$/;
const REFERENCE_PATH = /^docs\/[a-z0-9]+(?:-[a-z0-9]+)*\.md$/;

function problems(path: string, text: string, ids: readonly string[]): string[] {
  const dated = DATED_PATH.exec(path);
  if (dated === null && !REFERENCE_PATH.test(path)) return ['name or folder breaks the convention'];
  if (dated !== null && dated[2] !== dated[3]?.slice(0, 6)) return ['the folder is not the month of its date'];

  const fields = frontmatter(text);
  if (fields === null) return ['no frontmatter'];
  const type = dated?.[1] ?? 'reference';
  const found: string[] = [];
  const need = (ok: boolean, what: string) => void (ok || found.push(what));
  const related = fields.get('related');
  need(fields.get('type') === type, `type must be ${type}`);
  need(Boolean(fields.get('title')), 'title is missing');
  need(DATE.test(String(fields.get('updated'))), 'updated must be YYYY-MM-DD');
  need(Array.isArray(fields.get('scope')), 'scope must be a list');
  need(Array.isArray(related) && related.every((id) => ids.includes(id)), 'related must list existing ids');
  if (dated !== null) {
    need(DATE.test(String(fields.get('created'))), 'created must be YYYY-MM-DD');
    need(STATUS[type]?.includes(String(fields.get('status'))) === true, `status must be one of ${STATUS[type]?.join(', ')}`);
  }
  const known = dated === null ? ['type', 'title', 'updated', 'scope', 'related'] : ['type', 'title', 'status', 'created', 'updated', 'scope', 'related'];
  need([...fields.keys()].every((key) => known.includes(key)), `only these keys: ${known.join(', ')}`);
  return found;
}

it('every file under docs/ follows the conventions', () => {
  const ids = documentIds();
  assert.equal(new Set(ids).size, ids.length, 'ids are unique');
  assert.deepEqual(documents().flatMap((file) => problems(file.path, file.text, ids).map((what) => `${file.path}: ${what}`)), []);
});

it('the check itself works', () => {
  const plan = (status: string) => `---\ntype: plan\ntitle: T\nstatus: ${status}\ncreated: 2026-12-24\nupdated: 2026-12-24\nscope: [mcp]\nrelated: [design]\n---\n`;
  const at = 'docs/plans/202612/plan-20261224-a-b.md';
  assert.deepEqual(problems(at, plan('draft'), ['design']), []);
  assert.deepEqual(problems(at, plan('done'), ['design']).length, 1);
  assert.deepEqual(problems(at, plan('draft'), []).length, 1);
  assert.deepEqual(problems('docs/plans/202611/plan-20261224-a-b.md', plan('draft'), ['design']).length, 1);
  assert.deepEqual(problems('docs/Design_Notes.md', plan('draft'), ['design']).length, 1);
  assert.deepEqual(problems('docs/design.md', '# Design\n', []), ['no frontmatter']);
});
