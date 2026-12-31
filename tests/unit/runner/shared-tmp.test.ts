/** `/tmp` of Git for Windows, with a copy of its Bash: an open Git Bash of whoever runs the tests would hide a mistake. */
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { it } from 'node:test';

import { programFor } from '../../../src/runner/programs.ts';
import { temporaryFolder } from '../local/support.ts';
import { hostWith, ON_WINDOWS, place, scriptOf } from './support.ts';

function bashAlone() {
  const real = path.dirname(programFor('bash', hostWith())?.program ?? assert.fail('Git for Windows is missing'));
  const root = temporaryFolder().path;
  const [bin, etc, temp] = [path.join(root, 'usr', 'bin'), path.join(root, 'etc'), path.join(root, 'temp of the operator')];
  for (const folder of [bin, etc, temp]) mkdirSync(folder, { recursive: true });
  const isNeeded = (name: string) => ['bash.exe', 'sh.exe', 'cat.exe', 'sleep.exe', 'cygpath.exe'].includes(name) || /^msys-.*\.dll$/.test(name);
  for (const name of readdirSync(real).filter(isNeeded)) cpSync(path.join(real, name), path.join(bin, name));
  writeFileSync(path.join(etc, 'fstab'), 'none / cygdrive binary,posix=0,noacl,user 0 0\nnone /tmp usertemp binary,posix=0,noacl 0 0\n');
  return { temp, host: { env: { PATH: bin, SystemRoot: process.env['SystemRoot'] ?? '', TEMP: temp } } };
}

if (ON_WINDOWS) {
  it('is that of the operator, and stays when the first of several scripts has ended', async () => {
    const [{ temp, host }, { run }] = [bashAlone(), place()];
    const first = run(scriptOf('sleep 1'), { host });
    const second = run(scriptOf('sleep 3; echo "$TMPDIR" > /tmp/second; cygpath -w /tmp'), { host });
    await first;
    const third = await run(scriptOf('echo x > /tmp/third && cygpath -w /tmp'), { host });
    for (const ran of [third, await second]) assert.ok(ran.ended === 'by_itself' && ran.exitCode === 0 && ran.errors === '' && ran.output.trim() === temp, JSON.stringify([ran, temp]));
    assert.deepEqual(['second', 'third'].map((name) => existsSync(path.join(temp, name))), [true, true]);
  });

  it('without a folder of the operator it is one that stays', async () => {
    const [{ host }, { run, base }] = [bashAlone(), place()];
    const ran = await run(scriptOf('cygpath -w /tmp'), { host: { env: { ...host.env, TEMP: 'C:\\is\\not\\there' } } });
    assert.ok(ran.ended === 'by_itself' && ran.errors === '' && ran.output.trim() === base, JSON.stringify(ran));
  });
} else {
  it('is that of the system on Linux', async () => {
    const ran = await place().run(scriptOf('[ -d /tmp ] && echo there'));
    assert.ok(ran.ended === 'by_itself' && ran.output === 'there\n', JSON.stringify(ran));
  });
}
