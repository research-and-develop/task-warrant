/** Copies on their way into a real folder. */
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { it } from 'node:test';

import { carry, carryOn } from '../../../src/cli/backup-folder.ts';
import { checksumStore, OUTBOX } from '../../../src/local/index.ts';
import { copyName } from '../../../src/core/backup/copies.ts';
import { temporaryFolder } from '../local/support.ts';
import { bufferIo } from './buffer-io.ts';

const ready = 'a'.repeat(64);
const named = (number: number, day = '2027-01-02') => copyName({ id: '3f9a1c20', number, day });

async function setUp(text = 'sealed') {
  const own = temporaryFolder();
  const folder = path.join(temporaryFolder().path, 'copies');
  mkdirSync(folder);
  await checksumStore(own, OUTBOX, 1_000_000).keep(ready, Buffer.from(text));
  return { own, folder, copy: (number: number) => ({ folder, name: named(number), ready }) };
}

it('is written once, whole, and leaves the files of others alone', async () => {
  const { own, folder, copy } = await setUp();
  const others = ['notes.txt', `${named(1).replace('.backup', '')} (1).backup`, named(1).replace('3f9a1c20', 'aaaaaaaa')];
  for (const name of [...others, ...Array.from({ length: 12 }, (_, at) => named(at + 1))]) writeFileSync(path.join(folder, name), 'x');
  assert.deepEqual([await carry(own.path, copy(13)), await carry(own.path, copy(13))], ['written', 'there']);
  assert.equal(readFileSync(path.join(folder, named(13)), 'utf8'), 'sealed');
  assert.deepEqual(readdirSync(folder).sort(), [...others, ...[9, 10, 11, 12, 13].map((number) => named(number))].sort());
});

it('one that was cut short is written again', async () => {
  const { own, folder, copy } = await setUp();
  writeFileSync(path.join(folder, named(1)), 'sea');
  assert.equal(await carry(own.path, copy(1)), 'written');
  assert.equal(readFileSync(path.join(folder, named(1)), 'utf8'), 'sealed');
});

it('says why there is none, leaves nothing half done, and removes nothing then', async () => {
  const { own, folder, copy } = await setUp();
  const whyOf = async (to = copy(20), data = own.path) => { const result = await carry(data, to); return typeof result === 'object' ? result.why : assert.fail(result); };
  assert.match(await whyOf({ ...copy(1), folder: path.join(folder, 'gone') }), /not there/);
  assert.match(await whyOf({ ...copy(1), ready: 'b'.repeat(64) }), /could not lay the copy ready/);
  for (let number = 1; number <= 12; number++) writeFileSync(path.join(folder, named(number)), 'x');
  // A folder stands where the file should go.
  mkdirSync(path.join(folder, named(20)));
  writeFileSync(path.join(folder, named(20), 'in the way'), '');
  await whyOf();
  assert.deepEqual([readdirSync(folder).length, readdirSync(folder).some((name) => name.endsWith('.new'))], [13, false]);
  if (process.platform !== 'win32' && process.getuid?.() !== 0) {
    chmodSync(folder, 0o500);
    assert.match(await whyOf(copy(21)), /may not be written/);
    chmodSync(folder, 0o700);
  }
});

it('a failure is said, with what to do', async () => {
  const { own, folder, copy } = await setUp();
  const io = bufferIo();
  await carryOn(io, own.path, copy(1));
  await carryOn(io, own.path, copy(1));
  rmSync(folder, { recursive: true });
  await carryOn(io, own.path, copy(1));
  assert.deepEqual(io.stdout, ['Backup written.'], 'nothing is said when it was there');
  assert.match(io.stderr.join('\n'), /^NO BACKUP of this state: the folder is not there\.[^\n]*next unlock tries again[^\n]*$/);
});
