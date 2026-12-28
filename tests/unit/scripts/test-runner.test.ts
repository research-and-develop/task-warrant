/** scripts/test.ts must fail whenever a test did not run. Everything else we claim rests on that. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

const RUNNER = path.resolve(import.meta.dirname, '../../../scripts/test.ts');
const PASSES = "it('passes', () => {});";

/** Runs the runner over one file with this text. */
function run(text: string): { readonly status: number | null; readonly output: string } {
  const root = mkdtempSync(path.join(tmpdir(), 'twarrant-runner-'));
  try {
    const folder = path.join(root, 'tests', 'unit');
    mkdirSync(folder, { recursive: true });
    writeFileSync(path.join(folder, 'sample.test.ts'), `import { after, describe, it } from 'node:test';\n${text}\n`);
    // Without this the inner runner thinks it is a part of the outer one.
    const { NODE_TEST_CONTEXT: _, ...env } = process.env;
    const { status, stdout, stderr } = spawnSync(process.execPath, [RUNNER, 'unit/'], { encoding: 'utf8', env: { ...env, TWARRANT_TEST_ROOT: root } });
    return { status, output: stdout + stderr };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

describe('the test runner', { concurrency: 4 }, () => {
  it('passes when every test passed', () => {
    const { status, output } = run(PASSES);
    assert.equal(status, 0, output);
    assert.match(output, /^1 tests passed in 1 files$/m);
  });

  const bad: Readonly<Record<string, string>> = {
    'a test fails': `${PASSES} it('fails', () => { throw new Error('x'); });`,
    'a describe block breaks before its tests': `${PASSES} describe('block', () => { it('never runs', () => {}); throw new Error('x'); });`,
    'a hook of a describe block fails': `describe('block', () => { after(() => { throw new Error('x'); }); ${PASSES} });`,
    'a hook of the file fails': `after(() => { throw new Error('x'); }); ${PASSES}`,
    'the file breaks': `${PASSES} throw new Error('x');`,
    'a test is skipped': `${PASSES} it.skip('skipped', () => {});`,
    'there is no test': '',
  };
  for (const [why, text] of Object.entries(bad)) {
    it(`fails when ${why}`, () => {
      const { status, output } = run(text);
      assert.equal(status, 1, output);
    });
  }
});
