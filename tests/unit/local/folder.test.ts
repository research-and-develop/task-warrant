/** The folder, its keys and the claim on it. With real files, in a folder of the test. */
import assert from 'node:assert/strict';
import { chmodSync, existsSync, readdirSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

import { addressOf } from '../../../src/local/address.ts';
import { addKey, claimFolder, clientOf, createFolder, findFolder, identityOf, isClientName, listClients, LocalProblem, OPERATOR, removeKey } from '../../../src/local/index.ts';
import { isCurrentKey, readKey } from '../../../src/local/keys.ts';
import { ON_WINDOWS, temporaryFolder } from './support.ts';

const a = identityOf('a');

describe('the folder', () => {
  it('is made for this account only, and found again', () => {
    const folder = temporaryFolder();
    assert.deepEqual(findFolder(folder.path), folder);
    if (!ON_WINDOWS) assert.equal(statSync(folder.path).mode & 0o777, 0o700);
  });

  it('is not made by looking for it', () => {
    const missing = path.join(temporaryFolder().path, 'none');
    assert.equal(findFolder(missing), null);
    assert.equal(existsSync(missing), false);
  });

  it('has to be a full path to a folder', () => {
    const file = path.join(temporaryFolder().path, 'file');
    writeFileSync(file, '');
    for (const wrong of ['', '.', 'relative/folder', file]) assert.throws(() => findFolder(wrong), LocalProblem, wrong);
    for (const wrong of ['', 'relative', file, path.join(file, 'below')]) assert.throws(() => createFolder(wrong), LocalProblem, wrong);
  });

  it('is one service, whichever way it is written', () => {
    const folder = temporaryFolder();
    const link = path.join(path.dirname(folder.path), 'link');
    symlinkSync(folder.path, link, 'junction');
    const ways = [link, path.join(folder.path, '..', 'data'), ...(ON_WINDOWS ? [folder.path.toUpperCase()] : [])];
    for (const way of ways) assert.equal(addressOf(findFolder(way) ?? assert.fail(way)), addressOf(folder), way);
    assert.notEqual(addressOf(temporaryFolder()), addressOf(folder));
  });

  it('is refused when others can look in', () => {
    if (ON_WINDOWS) return;
    const folder = temporaryFolder();
    for (const mode of [0o750, 0o705, 0o770]) {
      chmodSync(folder.path, mode);
      assert.throws(() => findFolder(folder.path), /chmod 700/, mode.toString(8));
      assert.throws(() => createFolder(folder.path), /chmod 700/, mode.toString(8));
    }
    chmodSync(folder.path, 0o700);
  });

  it('is refused when its path is too long for a socket', () => {
    if (ON_WINDOWS) return;
    const folder = createFolder(path.join(temporaryFolder().path, 'x'.repeat(100)));
    assert.throws(() => addressOf(folder), /shorter/);
  });
});

describe('keys', () => {
  it('are 32 bytes, different every time, and closed to others', () => {
    const folder = temporaryFolder();
    assert.equal(addKey(folder, a), true);
    assert.equal(addKey(folder, OPERATOR), true);
    const [first, second] = [readKey(folder, a), readKey(folder, OPERATOR)];
    assert.equal(first?.length, 32);
    assert.notDeepEqual(first, second);
    if (!ON_WINDOWS) assert.equal(statSync(path.join(folder.path, 'client-a.key')).mode & 0o777, 0o600);
  });

  it('are never replaced, only removed and made anew', () => {
    const folder = temporaryFolder();
    addKey(folder, a);
    const first = readKey(folder, a) ?? assert.fail();
    assert.equal(addKey(folder, a), false);
    assert.deepEqual(readKey(folder, a), first);
    assert.equal(isCurrentKey(folder, a, first), true);
    assert.equal(removeKey(folder, a), true);
    assert.equal(isCurrentKey(folder, a, first), false);
    assert.equal(removeKey(folder, a), false);
    addKey(folder, a);
    assert.equal(isCurrentKey(folder, a, first), false, 'an old key stays dead under the same name');
  });

  it('are the list of agents; the operator and other files are not in it', () => {
    const folder = temporaryFolder();
    for (const name of ['b', 'operator', 'a']) addKey(folder, identityOf(name));
    addKey(folder, OPERATOR);
    for (const file of ['client-B.key', 'client-.key', 'client-c.key.bak', 'c.key', 'notes.txt']) writeFileSync(path.join(folder.path, file), '');
    assert.deepEqual(listClients(folder), ['a', 'b', 'operator']);
  });

  it('that are cut short, too long or open to others are none', () => {
    const folder = temporaryFolder();
    const file = path.join(folder.path, 'client-a.key');
    for (const size of [0, 31, 33]) {
      writeFileSync(file, Buffer.alloc(size), { mode: 0o600 });
      assert.equal(readKey(folder, a), null, String(size));
    }
    writeFileSync(file, Buffer.alloc(32));
    assert.notEqual(readKey(folder, a), null);
    if (ON_WINDOWS) return;
    chmodSync(file, 0o640);
    assert.equal(readKey(folder, a), null);
  });

  it('are looked up by names that can only be names', () => {
    const folder = temporaryFolder();
    for (const name of ['a', 'agent-01', '0', 'x'.repeat(32), 'con']) assert.equal(isClientName(name), true, name);
    for (const name of ['', '-a', 'A', 'a_b', 'a.b', '../a', 'a/b', 'a\\b', 'a\n', 'ä', 'x'.repeat(33)]) {
      assert.equal(isClientName(name), false, name);
      assert.equal(clientOf(identityOf(name)), null, name);
      assert.throws(() => addKey(folder, identityOf(name)), RangeError, name);
      assert.equal(readKey(folder, identityOf(name)), null, name);
      assert.equal(removeKey(folder, identityOf(name)), false, name);
    }
    for (const identity of ['', 'a', 'Operator', 'operator.key', '../operator']) assert.throws(() => addKey(folder, identity), RangeError, identity);
    assert.deepEqual(readdirSync(folder.path), []);
    assert.deepEqual([clientOf(OPERATOR), clientOf(identityOf(OPERATOR))], [null, 'operator']);
  });
});

it('a folder has one holder at a time', async () => {
  const folder = temporaryFolder();
  addKey(folder, a);
  const first = (await claimFolder(folder)) ?? assert.fail('nobody holds it');
  assert.equal(await claimFolder(folder), null);
  first.release();
  const second = (await claimFolder(folder)) ?? assert.fail('it was given back');
  second.release();
});

it('who comes while a folder is held waits a little, because several can start at the same moment', async () => {
  const folder = temporaryFolder();
  const first = (await claimFolder(folder)) ?? assert.fail('nobody holds it');
  const second = claimFolder(folder);
  await new Promise((resolve) => setTimeout(resolve, 30));
  first.release();
  ((await second) ?? assert.fail('it gave up at once')).release();
});
