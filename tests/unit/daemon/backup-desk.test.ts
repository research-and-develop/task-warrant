/** The backup, asked in every wrong order. In simulated time, without a pipe or a folder. */
import assert from 'node:assert/strict';
import { it } from 'node:test';

import type { AskedBackup, Copy } from '../../../src/core/backup/asked.ts';
import { readCopyName } from '../../../src/core/backup/copies.ts';
import { openCopy, readRecoveryKey } from '../../../src/vault/index.ts';
import { add, SECRET, secret, setUp } from './server-desk.support.ts';

const OVER = { status: 'over' };
const FOLDER = '/media/stick';
type At = Awaited<ReturnType<typeof setUp>>;

/** Switches it on as somebody who keeps the key. */
async function switchOn({ signsIn }: At, folder = FOLDER) {
  const at = await signsIn();
  const shown = await at.backup({ do: 'new_key' });
  const key = shown.status === 'key' ? shown.key : assert.fail(shown.status);
  const done = await at.backup({ do: 'on', folder, key });
  return { key, copy: done.status === 'done' && done.copy !== null ? done.copy : assert.fail(done.status) };
}
const copyOf = (answer: object): Copy => ('copy' in answer && answer.copy !== null ? (answer.copy as Copy) : assert.fail(JSON.stringify(answer)));
const inside = ({ outbox }: At, { ready }: Copy, key: string) => {
  const copy = openCopy(outbox.files.get(ready) ?? assert.fail('not ready'), readRecoveryKey(key) ?? assert.fail('no key'));
  return typeof copy === 'string' ? assert.fail(copy) : copy;
};

it('takes a sign-in for servers, and a key that came back', async () => {
  const all = await setUp();
  const { desk, signsIn, asks, outbox, entries } = all;
  const EVERY: readonly AskedBackup[] = [{ do: 'state' }, { do: 'new_key' }, { do: 'on', folder: FOLDER, key: null }, { do: 'off' }, { do: 'look', file: 'a'.repeat(64), key: '' }, { do: 'restore', folder: FOLDER }];
  for (const at of [desk(), await signsIn('unlock'), await signsIn('trust'), await signsIn('password')]) for (const asked of EVERY) assert.deepEqual(await at.backup(asked), OVER, asked.do);
  assert.deepEqual([await asks({ do: 'state' }), await asks({ do: 'on', folder: FOLDER, key: null }), await asks({ do: 'off' }), await asks({ do: 'restore', folder: FOLDER })], [{ status: 'state', copy: null }, { status: 'nothing' }, { status: 'nothing' }, { status: 'nothing' }]);
  const at = await signsIn();
  const shown = await at.backup({ do: 'new_key' });
  const key = shown.status === 'key' ? shown.key : '';
  assert.deepEqual([await at.backup({ do: 'on', folder: FOLDER, key: key.slice(0, 34) }), await at.backup({ do: 'on', folder: 'a\nb', key }), await (await signsIn()).backup({ do: 'on', folder: FOLDER, key })], [{ status: 'bad_key' }, { status: 'bad_folder' }, { status: 'bad_key' }], 'the key belongs to the one sign-in that saw it');
  assert.deepEqual([await at.backup({ do: 'on', folder: FOLDER, key }), outbox.files.size], [OVER, 0]);
  assert.equal(JSON.stringify(entries).includes(key.slice(0, 9)), false);
});

it('each change lays one copy ready, with the next number, and the key opens it', async () => {
  const all = await setUp();
  const { does, outbox, asks, entries } = all;
  await does(add('web-01'));
  const { key, copy } = await switchOn(all);
  assert.deepEqual([copy.folder, readCopyName(copy.name)?.number, inside(all, copy, key).servers.map(({ name }) => name)], [FOLDER, 1, ['web-01']]);
  const next = copyOf(await does(secret(SECRET, 'web-01')));
  assert.deepEqual([readCopyName(next.name)?.number, readCopyName(next.name)?.id, inside(all, next, key).servers[0]?.secrets['DB_PASSWORD']?.value, outbox.files.size], [2, readCopyName(copy.name)?.id, SECRET, 1]);
  const moved = copyOf(await asks({ do: 'on', folder: '/media/other', key: null }));
  assert.deepEqual([moved.folder, readCopyName(moved.name)?.number, inside(all, moved, key).head.computer], ['/media/other', 3, 'my-pc'], 'another folder keeps the key and the count');
  assert.ok(!JSON.stringify(inside(all, moved, key)).includes('/media/'), 'neither the folder nor the key is in it');
  const anew = await switchOn(all);
  assert.notEqual(readCopyName(anew.copy.name)?.id, readCopyName(copy.name)?.id);
  assert.deepEqual(await asks({ do: 'off' }), { status: 'done', copy: null });
  assert.deepEqual([outbox.files.size, (await does(add('web-02'))).status], [0, 'done']);
  assert.deepEqual(entries.flatMap((entry) => (entry.type === 'backup-changed' ? [entry.what] : [])), ['on', 'on', 'on', 'off']);
});

it('a copy that could not be laid ready is made up for at the next unlock', async () => {
  const all = await setUp();
  const { does, outbox, unlocks, vault } = all;
  const { key } = await switchOn(all);
  outbox.worksFor = 0;
  const missing = copyOf(await does(add('web-01')));
  assert.equal(outbox.files.has(missing.ready), false);
  outbox.worksFor = Number.POSITIVE_INFINITY;
  const [offer, opened] = await unlocks();
  assert.deepEqual([offer.status === 'offer' && offer.no_backup, copyOf(opened).ready, vault.copy], [false, missing.ready, copyOf(opened)]);
  assert.deepEqual(inside(all, copyOf(opened), key).servers.map(({ name }) => name), ['web-01']);
  const again = copyOf((await unlocks())[1]);
  assert.equal(again.name, copyOf(opened).name, 'the same file, also on another day');
});

it('a lock while a copy is laid ready opens nothing afterwards', async () => {
  const all = await setUp();
  const { does, signsIn, outbox, vault, environment, signIn } = all;
  await switchOn(all);
  await does(add('web-01'));
  outbox.files.clear();
  const at = await signsIn('unlock');
  await at.offer({ who: 'all', minutes: null, only: null, read_only: false, on: null });
  const opening = at.open();
  signIn.interrupt();
  void environment.operator.lock();
  assert.deepEqual([await opening, vault.isOpen, environment.operator.view().session.state], [OVER, false, 'locked']);
});

it('brings everything back at once, after a lock, and goes on with the same key', async () => {
  const there = await setUp();
  await there.does(add('web-01'));
  const { key } = await switchOn(there);
  const copy = copyOf(await there.does(secret(SECRET, 'web-01')));
  const bytes = there.outbox.files.get(copy.ready) ?? assert.fail();

  const here = await setUp();
  const { signsIn, unlocks, inbox, runner, environment, vault, entries } = here;
  await here.does(add('only-here'));
  await unlocks();
  const plan = environment.forClient('claude').plan({ script: 'disk-report', target: 'only-here', arguments: {} });
  environment.forClient('claude').run({ plan_id: plan.status === 'planned' ? plan.plan_id : '' });
  const at = await signsIn();
  const file = 'a'.repeat(64);
  inbox.files.set(file, bytes);
  const look = (text: string, name = file) => at.backup({ do: 'look', file: name, key: text });
  assert.deepEqual([await look('x'), await look(key, 'b'.repeat(64)), await at.backup({ do: 'restore', folder: FOLDER })], [{ status: 'bad_key' }, { status: 'no_backup' }, { status: 'nothing' }]);
  const seen = await look(key);
  assert.deepEqual(seen.status === 'copy' && [seen.number, seen.brings, seen.loses, seen.has_backup, seen.is_damaged], [2, ['web-01'], ['only-here'], false, false]);
  assert.deepEqual([runner.last.signal.aborted, vault.isOpen], [false, true], 'to look changes nothing');
  const done = await at.backup({ do: 'restore', folder: '/media/new' });
  assert.deepEqual([runner.last.signal.aborted, vault.isOpen, environment.operator.view().session.state], [true, false, 'locked']);
  assert.deepEqual([copyOf(done).folder, readCopyName(copyOf(done).name)?.number, inside(here, copyOf(done), key).servers.map(({ name }) => name)], ['/media/new', 1, ['web-01']]);
  assert.notEqual(readCopyName(copyOf(done).name)?.id, readCopyName(copy.name)?.id, 'so two computers never remove the copies of each other');
  await unlocks();
  assert.equal(vault.secretOf('web-01', 'DB_PASSWORD'), SECRET);
  assert.ok(entries.some((entry) => entry.type === 'backup-changed' && entry.what === 'restored'));
});

it('comes back over a vault that is damaged, and keeps a backup that is on here', async () => {
  const all = await setUp();
  const { does, signsIn, inbox, vaultStore, unlocks, vault } = all;
  await does(add('web-01'));
  const { key, copy } = await switchOn(all);
  const bytes = all.outbox.files.get(copy.ready) ?? assert.fail();
  await does(add('web-02'));
  const back = async () => {
    const at = await signsIn();
    inbox.files.set('a'.repeat(64), bytes);
    const seen = await at.backup({ do: 'look', file: 'a'.repeat(64), key });
    return [seen, await at.backup({ do: 'restore', folder: '/elsewhere' })] as const;
  };
  const [first, kept] = await back();
  assert.deepEqual([first.status === 'copy' && first.loses, copyOf(kept).folder, readCopyName(copyOf(kept).name)?.number], [['web-02'], FOLDER, 3], 'the folder and the count of here');
  for (const [name, old] of vaultStore.files) vaultStore.files.set(name, old.subarray(1));
  const [second, anew] = await back();
  assert.deepEqual([second.status === 'copy' && [second.is_damaged, second.loses], copyOf(anew).folder], [[true, []], '/elsewhere']);
  await unlocks();
  assert.deepEqual(vault.servers.map(({ name }) => name), ['web-01']);
});

it('a slow copy brings back nothing that was removed meanwhile', async () => {
  const all = await setUp();
  const { does, signsIn, outbox, unlocks, vault } = all;
  await switchOn(all);
  for (const name of ['web-01', 'web-02']) await does(add(name));
  await unlocks();
  const at = await signsIn();
  const waits = Promise.withResolvers<undefined>();
  const keep = outbox.keep.bind(outbox);
  outbox.keep = async (...args) => { outbox.keep = keep; await waits.promise; return keep(...args); };
  const slow = at.server(secret(SECRET, 'web-02'));
  while (vault.secretOf('web-02', 'DB_PASSWORD') === null) await new Promise((done) => { setImmediate(done); });
  const later = copyOf(await does({ do: 'remove', name: 'web-02' }));
  waits.resolve(undefined);
  await slow;
  assert.deepEqual([vault.servers.map(({ name }) => name), vault.secretOf('web-02', 'DB_PASSWORD'), vault.copy, [...outbox.files.keys()]], [['web-01'], null, later, [later.ready]]);
});

it('a lock forgets a key that was shown and a backup that was opened', async () => {
  const all = await setUp();
  const { key, copy } = await switchOn(all);
  const at = await all.signsIn();
  all.inbox.files.set('a'.repeat(64), all.outbox.files.get(copy.ready) ?? assert.fail());
  assert.equal((await at.backup({ do: 'look', file: 'a'.repeat(64), key })).status, 'copy');
  all.signIn.interrupt();
  assert.notEqual((await at.backup({ do: 'restore', folder: FOLDER })).status, 'done');
});

it('one read that fails switches no backup off', async () => {
  const all = await setUp();
  await switchOn(all);
  const at = await all.signsIn();
  const read = all.vaultStore.read.bind(all.vaultStore);
  let reads = 0;
  all.vaultStore.read = (checksum) => (++reads === 2 ? null : read(checksum));
  assert.deepEqual(await at.server(add('web-01')), { status: 'vault_damaged' });
  all.vaultStore.read = read;
  copyOf(await all.asks({ do: 'state' }));
});

it('what can not be written down or kept changes nothing', async () => {
  const all = await setUp();
  const { does, signsIn, journal, vaultStore, asks } = all;
  await does(add('web-01'));
  for (const broken of [() => { journal.works = false; }, () => { vaultStore.worksFor = 0; }]) {
    const at = await signsIn();
    const shown = await at.backup({ do: 'new_key' });
    broken();
    const { status } = await at.backup({ do: 'on', folder: FOLDER, key: shown.status === 'key' ? shown.key : '' });
    assert.match(status, /^not_(recorded|saved)$/);
    [journal.works, vaultStore.worksFor] = [true, Number.POSITIVE_INFINITY];
    assert.deepEqual(await asks({ do: 'state' }), { status: 'state', copy: null });
  }
});
