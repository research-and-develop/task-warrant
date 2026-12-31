/** Which scripts the service offers: those of the list that counts now, as long as they can be read whole. */
import assert from 'node:assert/strict';
import { it } from 'node:test';

import { readScript, type Script } from '../../../src/core/scripts/script.ts';
import { Catalogue, checksumOf, prepare, type Trusted } from '../../../src/scripts/index.ts';
import { scriptText } from '../core/scripts/support.ts';
import { Shelf } from './shelf.ts';

const scriptOf = (name: string, body = 'df -h'): Script => {
  const read = readScript({ text: scriptText({ name, body }), files: [] });
  return read.ok ? read.script : assert.fail(name);
};

function setUp() {
  const shelf = new Shelf();
  const at = { listed: null as string | null, reads: 0 };
  const bytes = { read: (checksum: string) => { at.reads += 1; return shelf.read(checksum); } };
  const catalogue = new Catalogue(bytes, () => at.listed);
  const lists = async (...scripts: Script[]) => {
    const all = scripts.map((script): Trusted => ({ name: script.header.name, checksum: checksumOf(script), since: 0 }));
    at.listed = (await prepare(shelf, all, scripts))?.checksum ?? assert.fail('not kept');
  };
  return { shelf, at, catalogue, lists, names: () => catalogue.scripts().map(({ header }) => header.name) };
}

it('follows the list that counts, and reads only what is new', async () => {
  const { at, catalogue, lists, names } = setUp();
  assert.deepEqual([names(), at.reads], [[], 0]);
  await lists(scriptOf('b'), scriptOf('a'));
  assert.deepEqual([names(), names(), at.reads], [['a', 'b'], ['a', 'b'], 3], 'the list and two copies, once');
  const [first] = catalogue.scripts();
  await lists(scriptOf('a', 'new'), scriptOf('b'));
  assert.deepEqual([names(), at.reads], [['a', 'b'], 5], 'the list and one copy');
  assert.notEqual(catalogue.scripts()[0]?.checksum, first?.checksum);
  at.listed = null;
  assert.deepEqual(names(), []);
});

it('leaves out what is damaged, and has it again as soon as it can be read', async () => {
  const { shelf, at, lists, names } = setUp();
  await lists(scriptOf('a'), scriptOf('b'));
  const [copy, list] = [checksumOf(scriptOf('a')), at.listed ?? ''];
  for (const [damaged, left] of [[copy, ['b']], [list, []]] as const) {
    const bytes = shelf.read(damaged) ?? assert.fail('none');
    shelf.files.set(damaged, new Uint8Array(3));
    const other = new Catalogue(shelf, () => at.listed);
    const others = () => other.scripts().map(({ header }) => header.name);
    assert.deepEqual(others(), left);
    shelf.files.set(damaged, bytes);
    assert.deepEqual(others(), ['a', 'b']);
  }
  assert.deepEqual(names(), ['a', 'b']);
});

it('never offers a script under a name that it doesn\'t give itself', async () => {
  const { shelf, at, names } = setUp();
  const [one, other] = [scriptOf('a'), scriptOf('b')];
  const all = [{ name: 'a', checksum: checksumOf(one), since: 0 }, { name: 'c', checksum: checksumOf(other), since: 0 }];
  at.listed = (await prepare(shelf, all, [one, other]))?.checksum ?? '';
  assert.deepEqual(names(), ['a']);
});

it('reads a copy anew for each run', async () => {
  const { shelf, catalogue, lists } = setUp();
  const script = scriptOf('a');
  await lists(script);
  const [{ checksum } = assert.fail('none')] = catalogue.scripts();
  assert.deepEqual(catalogue.copy(checksum), script);
  shelf.files.set(checksum, Buffer.from('echo harmful'));
  assert.equal(catalogue.copy(checksum), null);
});
