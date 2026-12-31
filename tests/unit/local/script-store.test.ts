import assert from 'node:assert/strict';
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { it } from 'node:test';

import { scriptStore } from '../../../src/local/index.ts';
import { temporaryFolder } from './support.ts';

const [A, B] = ['a'.repeat(64), 'b'.repeat(64)];

it('keeps bytes under a checksum, and gives nothing else of the folder away', async () => {
  const folder = temporaryFolder();
  writeFileSync(path.join(folder.path, 'sign-in'), 'secret');
  const store = scriptStore(folder);
  assert.deepEqual([store.read(A), store.pointed], [null, null], 'before there is any');
  assert.ok(await store.keep(A, Buffer.from('one')));
  assert.equal(Buffer.from(store.read(A) ?? []).toString(), 'one');
  writeFileSync(path.join(folder.path, 'scripts', 'other'), 'other');
  for (const name of ['../sign-in', 'other', '', 'list', A.toUpperCase()]) assert.equal(store.read(name), null, name);
});

it('points to one, or to none, and takes nothing else for a pointer', async () => {
  const folder = temporaryFolder();
  const store = scriptStore(folder);
  await store.point(null);
  await store.point(A);
  assert.equal(store.pointed, A);
  for (const text of ['', 'x', `${A}${A}`, '../sign-in']) {
    writeFileSync(path.join(folder.path, 'scripts', 'list'), text);
    assert.equal(store.pointed, null, text);
  }
  await store.point(null);
  assert.deepEqual(readdirSync(path.join(folder.path, 'scripts')), []);
});

it('removes the others, also what a crash left half written, and stands what it can\'t remove', async () => {
  const folder = temporaryFolder();
  const store = scriptStore(folder);
  store.keepOnly(new Set());
  for (const name of [A, B]) await store.keep(name, Buffer.from(name));
  await store.point(A);
  writeFileSync(path.join(folder.path, 'scripts', `${B}.new`), 'half');
  mkdirSync(path.join(folder.path, 'scripts', 'folder'));
  store.keepOnly(new Set([A]));
  assert.deepEqual(readdirSync(path.join(folder.path, 'scripts')).sort(), [A, 'folder', 'list']);
});
