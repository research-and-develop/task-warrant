import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { it } from 'node:test';

import { readScript } from '../../../src/core/scripts/script.ts';
import { checksumOf, copyOf, prepare, trustedIn } from '../../../src/scripts/index.ts';
import { scriptText } from '../core/scripts/support.ts';
import { Shelf } from './shelf.ts';

const script = (name: string, body = 'df -h') => {
  const read = readScript({ text: scriptText({ name, body, more: ['# file: lib/ä.sh'.replace('ä', 'a')] }), files: [{ path: 'lib/a.sh', text: 'echo "ä\\n"\n' }] });
  return read.ok ? read.script : assert.fail(JSON.stringify(read.problems));
};
const entry = (name: string) => ({ name, checksum: checksumOf(script(name)), since: 5 });

it('gives back what was kept, in the order of the names', async () => {
  const shelf = new Shelf();
  const kept = await prepare(shelf, [entry('b'), entry('a')], [script('b'), script('a')]) ?? assert.fail('not kept');
  assert.deepEqual(trustedIn(shelf, kept.checksum), [entry('a'), entry('b')]);
  assert.deepEqual(copyOf(shelf, entry('a').checksum), script('a'));
  assert.deepEqual([...kept.needed].sort(), [...shelf.files.keys()].sort());
});

it('notices every changed byte, in a copy and in the list', async () => {
  const shelf = new Shelf();
  const kept = await prepare(shelf, [entry('a')], [script('a')]) ?? assert.fail('not kept');
  for (const [name, read] of [[kept.checksum, trustedIn], [entry('a').checksum, copyOf]] as const) {
    const bytes = shelf.read(name) ?? assert.fail('gone');
    for (let at = 0; at < bytes.length; at++) {
      const changed = Uint8Array.from(bytes);
      changed[at] = (changed[at] ?? 0) ^ 1;
      shelf.files.set(name, changed);
      assert.equal(read(shelf, name), null, `byte ${at}`);
    }
    shelf.files.set(name, bytes.subarray(0, -1));
    assert.equal(read(shelf, name), null, 'cut');
    shelf.files.delete(name);
    assert.equal(read(shelf, name), null, 'gone');
    shelf.files.set(name, bytes);
    assert.notEqual(read(shelf, name), null);
  }
});

it('takes a list only for a list, and a copy only for a copy', async () => {
  const shelf = new Shelf();
  const kept = await prepare(shelf, [entry('a')], [script('a')]) ?? assert.fail('not kept');
  assert.deepEqual([trustedIn(shelf, entry('a').checksum), copyOf(shelf, kept.checksum)], [null, null]);
});

it('changes nothing when the disk is full, at whichever write', async () => {
  for (const worksFor of [0, 1, 2]) {
    const shelf = new Shelf();
    const before = await prepare(shelf, [entry('a')], [script('a')]) ?? assert.fail('not kept');
    shelf.worksFor = worksFor;
    assert.equal(await prepare(shelf, [entry('a'), entry('b'), entry('c')], [script('b'), script('c')]), null);
    assert.deepEqual([trustedIn(shelf, before.checksum), copyOf(shelf, entry('a').checksum)], [[entry('a')], script('a')]);
  }
});

it('a copy with the right checksum that is no script of ours is none', () => {
  const shelf = new Shelf();
  const text = scriptText();
  for (const json of [[], [1], [text.replaceAll('\n', '\r\n')], [text, ['a', '']], [text, 1], [text, ['a']], ['echo'], {}, null]) {
    const bytes = Buffer.from(JSON.stringify(json));
    const name = createHash('sha256').update(bytes).digest('hex');
    shelf.files.set(name, bytes);
    assert.equal(copyOf(shelf, name), null, JSON.stringify(json));
  }
});
