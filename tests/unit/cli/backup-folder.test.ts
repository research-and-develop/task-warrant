/** Copies on their way into a real folder. */
import assert from 'node:assert/strict';
import { chmodSync, linkSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { it } from 'node:test';

import { mustBeWritable, newestIn } from '../../../src/cli/backup-file.ts';
import { carry, carryOn, whyNot } from '../../../src/cli/backup-folder.ts';
import { checksumStore, OUTBOX } from '../../../src/local/index.ts';
import { copyName } from '../../../src/core/backup/copies.ts';
import { sealCopy } from '../../../src/vault/index.ts';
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

it('a folder that is out of reach is said in words, and a question ends as one', async () => {
  const { own, folder } = await setUp();
  assert.match(whyNot(Object.assign(new Error('unknown error'), { code: 'UNKNOWN' })), /^the folder can't be reached\. Is the computer that has it on/);
  const gone = path.join(folder, 'gone', 'further');
  await assert.rejects(mustBeWritable(gone, own.path), /connected\? [^.]/);
  await assert.rejects(newestIn(gone, null), /connected\? [^.]/);
});

/** One that says of itself what its name says. */
const sealed = (number: number, state: string, day = '2027-01-02') => sealCopy([], { key: Buffer.alloc(32, 1).toString('base64'), id: '3f9a1c20', number }, state.repeat(64), `${day}T10:00:00.000Z`, 'my-pc');

it('never writes over another state, as after the folder of the service was set back', async () => {
  const { own, folder, copy } = await setUp();
  await checksumStore(own, OUTBOX, 1_000_000).keep(ready, sealed(7, 'a'));
  for (const [number, day] of [[7, '2027-01-02'], [7, '2027-01-01'], [9, '2027-01-02']] as const) {
    const [name, bytes] = [named(number, day), sealed(number, 'b', day)];
    writeFileSync(path.join(folder, name), bytes);
    const result = await carry(own.path, copy(7));
    assert.match(typeof result === 'object' ? `${result.why} ${result.next ?? ''}` : result, new RegExp(`^number ${number} is there already, of another state[^]*--new-key$`));
    assert.deepEqual(readFileSync(path.join(folder, name)), Buffer.from(bytes));
    rmSync(path.join(folder, name));
  }
  // The same state once more, an older one, and one with a false name are no reason.
  for (const [number, state, as] of [[7, 'a', 7], [6, 'b', 6], [2, 'b', 900]] as const) writeFileSync(path.join(folder, named(as, number === 7 ? '2027-01-01' : '2027-01-02')), sealed(number, state));
  assert.equal(await carry(own.path, copy(7)), 'written');
});

it('repairs its own file when it is damaged, and writes through no link', async () => {
  const { own, folder, copy } = await setUp();
  const victim = path.join(folder, '..', 'victim.txt');
  writeFileSync(victim, 'mine');
  linkSync(victim, path.join(folder, `${named(1)}.new`));
  linkSync(victim, path.join(folder, named(2)));
  assert.deepEqual([await carry(own.path, copy(1)), await carry(own.path, copy(2)), readFileSync(victim, 'utf8')], ['written', 'written', 'mine']);
  writeFileSync(path.join(folder, named(2)), Buffer.alloc(6));
  assert.deepEqual([await carry(own.path, copy(2)), await carry(own.path, copy(2)), readFileSync(path.join(folder, named(2)), 'utf8')], ['written', 'there', 'sealed']);
});

it('the newest is the one that says so itself, not the one with the highest name', async () => {
  const { folder } = await setUp();
  for (const [number, as] of [[1, 1], [2, 2], [1, 900], [2, 950]] as const) writeFileSync(path.join(folder, named(as)), sealed(number, 'a'));
  assert.equal(await newestIn(folder, null), path.join(folder, named(2)));
  writeFileSync(path.join(folder, named(3)), 'damaged');
  assert.equal(await newestIn(folder, null), path.join(folder, named(3)), 'a damaged one is no secret');
});
