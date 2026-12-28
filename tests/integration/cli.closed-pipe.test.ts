/** Nobody reads what the CLI prints: the exit code stays, and nothing of Node's own error text appears. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { it } from 'node:test';

import { commandUnderTest } from './lib/executable.ts';

for (const [args, closed, code] of [[['--help'], 'stdout', 0], [['version'], 'stdout', 0], [['nope'], 'stderr', 2]] as const) {
  it(`"${args.join(' ')}" with a closed ${closed}`, async () => {
    const [executable, ...first] = commandUnderTest();
    const child = spawn(executable, [...first, ...args], { cwd: tmpdir(), stdio: 'pipe' });
    let said = '';
    for (const name of ['stdout', 'stderr'] as const) {
      if (name === closed) child[name].destroy();
      else child[name].setEncoding('utf8').on('data', (text: string) => { said += text; });
    }
    const exitCode = await new Promise((resolve) => child.once('exit', resolve));
    assert.deepEqual({ exitCode, said }, { exitCode: code, said: '' });
  });
}
