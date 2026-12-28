/**
 * The compiled CLI under Node's permission model, allowed to read its own
 * package and nothing else: no network, no file writes, no child processes.
 */
import assert from 'node:assert/strict';
import path from 'node:path';
import { it } from 'node:test';

import { COMPILED_CLI, ROOT, runOnce } from './lib/executable.ts';

const RESTRICTED = ['--permission', `--allow-fs-read=${path.join(ROOT, 'dist')}`, `--allow-fs-read=${path.join(ROOT, 'package.json')}`];

const restricted = (...args: string[]) => runOnce([process.execPath, ...RESTRICTED], args);

for (const args of [['--help'], ['version']]) {
  it(`"${args.join(' ')}" needs nothing but its own files`, () => {
    const outcome = restricted(COMPILED_CLI, ...args);
    assert.deepEqual({ exitCode: outcome.exitCode, stderr: outcome.stderr }, { exitCode: 0, stderr: '' });
  });
}

it('the restriction is real: the same flags refuse the network, a write and a child process', () => {
  const probe = `
    const refused = (error) => error?.code === 'ERR_ACCESS_DENIED' || error?.cause?.code === 'ERR_ACCESS_DENIED';
    const attempt = async (run) => { try { await run(); return false; } catch (error) { return refused(error); } };
    console.log(JSON.stringify([
      await attempt(() => fetch('http://127.0.0.1:49151/')),
      await attempt(() => process.getBuiltinModule('node:fs').writeFileSync('twarrant-probe', '')),
      await attempt(() => process.getBuiltinModule('node:child_process').spawnSync(process.execPath, ['-v'])),
    ]));`;
  assert.equal(restricted('--input-type=module', '--eval', probe).stdout, '[true,true,true]\n');
});
