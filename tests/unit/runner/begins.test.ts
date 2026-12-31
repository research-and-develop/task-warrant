/** Whether a script begins at all: not once it was stopped, and not where it could get what is the operator's. */
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { it } from 'node:test';

import { run as runProgram } from '../../../src/runner/running.ts';
import { forBash, hostWith, ON_WINDOWS, place, scriptOf } from './support.ts';

const NEVER = { ended: 'stopped', exitCode: null, output: '', errors: '', isAllGone: true, isRemoved: true };

it('one that is stopped before never does anything', async () => {
  const { run, outer, left } = place();
  const marker = path.join(outer, 'marker');
  const script = scriptOf(`echo x > "${forBash(marker)}"`);
  const soon = new AbortController();
  const second = run(script, { signal: soon.signal });
  soon.abort();
  assert.deepEqual([await run(script, { signal: AbortSignal.abort() }), await second, existsSync(marker), left()], [NEVER, NEVER, false, []]);
});

/** Past the folder and everything that is made for a run. */
function program(folder: string, text: string) {
  const control = path.join(folder, 'control');
  mkdirSync(control, { recursive: true });
  const file = path.join(folder, 'a.js');
  writeFileSync(file, text);
  return { program: process.execPath, file, folder, env: { SystemRoot: process.env['SystemRoot'] ?? '' }, control, marked: null };
}

it('nor does one that is stopped while its guard is started', async () => {
  const { outer } = place();
  const marker = path.join(outer, 'marker');
  const stop = new AbortController();
  const running = runProgram(program(outer, `require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'x')`), hostWith(), stop.signal, 1_000);
  stop.abort();
  assert.deepEqual([(await running)?.ended, existsSync(marker)], ['stopped', false]);
});

it('one that takes away the sign that it has begun is still told', async () => {
  const ran = await place().run(scriptOf('echo done; rm -f "$HOME/../control/ready"; exit 3'));
  assert.deepEqual([ran.ended, ran.ended === 'not_started' || [ran.exitCode, ran.output]], ['by_itself', [3, 'done\n']]);
});

if (ON_WINDOWS) {
  it('a folder with a path that is too long is refused, and costs nobody the service', async () => {
    const long = place('x'.repeat(200));
    assert.deepEqual([await long.run(scriptOf('echo')), long.left()], [{ ended: 'not_started', why: 'no_folder' }, []]);
    const folder = path.join(long.outer, 'y'.repeat(60));
    assert.equal(await runProgram(program(folder, ''), hostWith(), new AbortController().signal, 1_000), null);
  });
} else {
  it('a folder with a ":" is refused, because the ssh of the operator would be found then', async () => {
    const { run, left } = place('a:b');
    assert.deepEqual([await run(scriptOf('command -v ssh')), left()], [{ ended: 'not_started', why: 'no_folder' }, []]);
  });
}
