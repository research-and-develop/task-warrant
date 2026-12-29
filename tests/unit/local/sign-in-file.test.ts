import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { it } from 'node:test';
import { pathToFileURL } from 'node:url';

import { keepSignIn, LocalProblem, readSignIn } from '../../../src/local/index.ts';
import { ON_WINDOWS, temporaryFolder } from './support.ts';

const text = (bytes: Uint8Array | null) => (bytes === null ? null : Buffer.from(bytes).toString());

it('none, then one, then another in its place, for this account alone', async () => {
  const folder = temporaryFolder();
  assert.equal(readSignIn(folder), null);
  for (const content of ['one', 'another that is longer', 'x']) {
    assert.equal(await keepSignIn(folder, Buffer.from(content)), true);
    assert.equal(text(readSignIn(folder)), content);
  }
  assert.equal(existsSync(path.join(folder.path, 'sign-in.new')), false);
  if (!ON_WINDOWS) assert.equal(statSync(path.join(folder.path, 'sign-in')).mode & 0o777, 0o600);
});

it('one that can\'t be read is not taken for none, and a huge one is not read whole', () => {
  const folder = temporaryFolder();
  mkdirSync(path.join(folder.path, 'sign-in'));
  assert.throws(() => readSignIn(folder), LocalProblem);
  assert.throws(() => readSignIn({ path: 'no\0path' }), LocalProblem);
  const other = temporaryFolder();
  writeFileSync(path.join(other.path, 'sign-in'), Buffer.alloc(3_000_000));
  assert.equal(readSignIn(other)?.length, 1024 * 1024);
});

it('when it can\'t be written the old one stays, and it tries again for a while', async () => {
  const folder = temporaryFolder();
  await keepSignIn(folder, Buffer.from('old'));
  mkdirSync(path.join(folder.path, 'sign-in.new'));
  assert.equal(await keepSignIn(folder, Buffer.from('new'), 100), false);
  assert.equal(text(readSignIn(folder)), 'old');
  if (!ON_WINDOWS) return;
  // On Windows a program that only reads it is in the way too. Once it has gone, the next try works.
  const free = temporaryFolder();
  await keepSignIn(free, Buffer.from('old'));
  const reader = openSync(path.join(free.path, 'sign-in'), 'r');
  assert.equal(await keepSignIn(free, Buffer.from('new'), 100), false);
  setTimeout(() => { closeSync(reader); }, 200);
  assert.equal(await keepSignIn(free, Buffer.from('new')), true);
  assert.equal(text(readSignIn(free)), 'new');
});

it('a process that is killed while it writes leaves the old one or the new one, whole', async () => {
  const folder = temporaryFolder();
  const module = pathToFileURL(path.join(import.meta.dirname, '..', '..', '..', 'src', 'local', 'index.ts')).href;
  const script = `const { keepSignIn } = await import(${JSON.stringify(module)}); for (let n = 0; ; n++) await keepSignIn({ path: process.argv[1] }, Buffer.from(String(n % 10).repeat(100_000)));`;
  for (let round = 0; round < 5; round++) {
    const child = execFile(process.execPath, ['--input-type=module', '-e', script, folder.path]);
    const ended = new Promise((resolve) => child.once('exit', resolve));
    const giveUp = performance.now() + 5_000;
    while (!existsSync(path.join(folder.path, 'sign-in')) && performance.now() < giveUp) await new Promise((resolve) => setTimeout(resolve, 5));
    await new Promise((resolve) => setTimeout(resolve, 20 + 13 * round));
    child.kill('SIGKILL');
    await ended;
    assert.match(readFileSync(path.join(folder.path, 'sign-in'), 'utf8'), /^(\d)\1{99999}$/);
  }
});
