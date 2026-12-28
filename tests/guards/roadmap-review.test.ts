/**
 * A plan is complete only once the pending plans were looked at again: its id
 * needs a row under Reviews in docs/roadmap.md that says what that changed
 * (docs/roadmap.md#after-each-plan).
 */
import assert from 'node:assert/strict';
import { globSync } from 'node:fs';
import path from 'node:path';
import { it } from 'node:test';

import { frontmatter } from '../../scripts/lib/frontmatter.ts';
import { readText, ROOT } from './lib/files.ts';

/** Ids of finished plans whose review is missing or says nothing. */
function unreviewed(plans: readonly { readonly id: string; readonly text: string }[], roadmap: string): string[] {
  const section = /^## Reviews$([\s\S]*)/m.exec(roadmap)?.[1] ?? '';
  const rows = section.split(/^## /m)[0]?.split('\n').map((line) => line.split('|').map((cell) => cell.trim())) ?? [];
  const isReviewed = (id: string) => rows.some(([, date = '', finished = '', changed = '']) => /^\d{4}-\d{2}-\d{2}$/.test(date) && finished.includes(`[${id}]`) && changed !== '');
  return plans.filter(({ text }) => frontmatter(text)?.get('status') === 'complete').map(({ id }) => id).filter((id) => !isReviewed(id));
}

it('every complete plan has its review in the roadmap', () => {
  const plans = globSync('docs/plans/**/*.md', { cwd: ROOT }).map((file) => ({ id: path.basename(file, '.md'), text: readText(file) }));
  assert.deepEqual(unreviewed(plans, readText('docs/roadmap.md')), [], 'review the pending plans, then add a row to docs/roadmap.md#reviews');
});

it('the check itself works', () => {
  const plan = (status: string) => [{ id: 'plan-20261228-a', text: `---\ntype: plan\nstatus: ${status}\n---\n` }];
  const roadmap = (row: string) => `# Roadmap\n\n[plan-20261228-a](x.md)\n\n## Reviews\n\n| Date | Finished | What it changed |\n| --- | --- | --- |\n${row}\n`;
  const link = '[plan-20261228-a](plans/202612/plan-20261228-a.md)';
  assert.deepEqual(unreviewed(plan('complete'), roadmap('')), ['plan-20261228-a']);
  assert.deepEqual(unreviewed(plan('complete'), roadmap(`| 2026-12-28 | ${link} | |`)), ['plan-20261228-a']);
  assert.deepEqual(unreviewed(plan('complete'), roadmap(`| 2026-12-28 | ${link} | nothing: no pending plan uses it |`)), []);
  assert.deepEqual(unreviewed(plan('active'), roadmap('')), []);
});
