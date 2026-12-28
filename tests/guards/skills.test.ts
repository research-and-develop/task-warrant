/**
 * Each project skill has one full copy in .agents/skills/ and a stub in
 * .claude/skills/ that points at it (docs/wiki-conventions.md#skills).
 */
import assert from 'node:assert/strict';
import { globSync } from 'node:fs';
import path from 'node:path';
import { it } from 'node:test';

import { readText, ROOT } from './lib/files.ts';

const names = (folder: string): string[] =>
  globSync(`${folder}/*/SKILL.md`, { cwd: ROOT }).map((file) => path.basename(path.dirname(file))).sort();

const header = (text: string): string => /^---\n[\s\S]*?\n---\n/.exec(text)?.[0] ?? '';

const skills = names('.agents/skills');

it('every skill has a stub, and every stub a skill', () => {
  assert.ok(skills.length > 0);
  assert.deepEqual(names('.claude/skills'), skills);
});

for (const name of skills) {
  it(`${name}: the stub repeats the frontmatter and points at the skill`, () => {
    const full = readText(`.agents/skills/${name}/SKILL.md`);
    const stub = readText(`.claude/skills/${name}/SKILL.md`);
    assert.match(header(full), new RegExp(`^name: ${name}$`, 'm'));
    assert.match(header(full), /^description: /m);
    assert.equal(header(stub), header(full));
    assert.ok(stub.includes(`.agents/skills/${name}/SKILL.md`));
  });
}
