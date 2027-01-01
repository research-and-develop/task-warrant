/** `twarrant backup`, `restore` and the ends of secrets, as somebody types them, with real folders and a real pipe. */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { it, type TestContext } from 'node:test';

import { dayOf } from '../../../src/cli/time-text.ts';
import { createEnvironment } from '../../../src/environment/index.ts';
import { dayAfter } from '../../../src/kit/time/index.ts';
import { temporaryFolder } from '../local/support.ts';
import { atWorkWith, PASSWORD } from './sign-in.support.ts';
import { twarrant } from './support.ts';

const SECRET = 'geheim-geheim';
const KEY = /^ {2}((?:[A-Z2-7]{4}-){6}[A-Z2-7]{4})\n {2}((?:[A-Z2-7]{4}-){6}[A-Z2-7]{4})$/m;
const VALUE = [/^DB_PASSWORD for /, SECRET] as const;
const UNTIL = /^Until when does it work\?/;
const today = dayOf(Date.now());
const inDays = (days: number) => dayAfter(today, days) ?? '';

async function setUp(t: TestContext) {
  const all = await atWorkWith(t, ['claude'], createEnvironment);
  const { operator } = all;
  const place = path.join(temporaryFolder().path, 'My Backup');
  const adds = (name: string, by = operator) => by.runs(['servers', 'add', name], by.signIn());
  const sets = (until: string, ...servers: string[]) => operator.runs(['secrets', 'set', 'DB_PASSWORD', ...servers], [...operator.signIn(), VALUE, [UNTIL, until]]);
  let key = '';
  const switchesOn = async (...more: string[]) => {
    const done = await operator.runs(['backup', 'on', place, ...more], [...operator.signIn(), [/^Paste it here/, 'nothing'], [/^Paste it here/, (seen) => { const [, one, two] = KEY.exec(seen) ?? assert.fail(seen); key = `${one}-${two}`; return key; }]]);
    return { ...done, key };
  };
  const copies = () => readdirSync(place).sort();
  return { ...all, place, adds, sets, switchesOn, copies };
}

it('from the first copy to a new computer with a new password', async (t) => {
  const { operator, folder, place, adds, sets, switchesOn, copies } = await setUp(t);
  await adds('web-01');
  assert.match((await twarrant(folder, 'backup')).err.join(), /locked, so nobody can see/);
  const on = await switchesOn();
  assert.deepEqual([on.exitCode, on.left, on.err], [0, 0, '']);
  assert.match(on.seen, /shown only now[^]*That is not this key/);
  assert.match(on.out, /^Backup is on\. Each change goes to [^\n]*My Backup from now on\.\nBackup written\.$/);
  const set = await sets('never', 'web-01');
  assert.deepEqual([set.exitCode, set.out], [0, 'DB_PASSWORD is set for web-01. It has no end.\nBackup written.']);
  assert.deepEqual(copies().map((name) => name.slice(21, 27)), ['000001', '000002']);
  const everything = [...copies().map((name) => readFileSync(path.join(place, name), 'latin1')), ...readdirSync(folder.path, { recursive: true, withFileTypes: true }).filter((one) => one.isFile()).map((one) => readFileSync(path.join(one.parentPath, one.name), 'latin1')), on.out, on.err].join('\n');
  for (const text of [SECRET, on.key, on.key.slice(0, 19)]) assert.ok(!everything.includes(text), 'neither the secret nor the key lies anywhere');

  const checked = await operator.runs(['backup', 'check'], [...operator.signIn(), [/^Recovery key: $/, 'AAAA'], [/^Recovery key: $/, on.key]]);
  assert.equal(checked.exitCode, 0, checked.err);
  assert.match(checked.out, /^Made +\d{4}-\d\d-\d\d \d\d:\d\d on [^\n]*number 2\nThe same +1 server\n\nYour key opens it\. Nothing was changed\.$/m);

  const other = await setUp(t);
  other.operator.password = 'another password altogether';
  const back = await other.operator.runs(['restore', place], [[/^Password: $/, PASSWORD], ...other.operator.signIn().slice(1), [/^Recovery key: $/, on.key.toLowerCase()], [/^Enter brings it back/, '']]);
  assert.deepEqual([back.exitCode, back.left], [0, 0], back.err);
  assert.match(back.seen, /^Brings back +web-01$[^]*The backup goes on in [^\n]*My Backup, with the same recovery key/m);
  assert.match(back.out, /^Your servers and secrets are back\. Everything is locked[^]*\nBackup written\.$/);
  other.operator.password = PASSWORD;
  await other.operator.unlocks('claude');
  const [line] = (await twarrant(other.folder, 'servers', '--json')).out;
  assert.deepEqual(JSON.parse(line ?? ''), { name: 'web-01', login: null, secrets: ['DB_PASSWORD'], ends: { DB_PASSWORD: 'never' } });
  const state = await twarrant(other.folder, 'backup');
  assert.match(state.out.join('\n'), /^folder +[^\n]*My Backup\nnewest +taskwarrant-[0-9a-f]{8}-000001-/);
  const two = await other.operator.runs(['restore', place], []);
  assert.match(two.err, /copies there are of 2 different vaults\. Say which one/);
});

it('shows what would be lost, and takes a whole word for it', async (t) => {
  const { operator, folder, place, adds, sets, switchesOn, copies } = await setUp(t);
  await adds('web-01');
  await sets('never', 'web-01');
  const { key } = await switchesOn();
  const [old = ''] = copies();
  // Seven codes are not enough for all of this.
  await operator.takesFactor(['second-factor', 'new'], operator.signIn());
  await adds('db-01');
  await operator.runs(['secrets', 'set', 'DB_PASSWORD', 'web-01'], [...operator.signIn(), [VALUE[0], 'another-value'], [UNTIL, 'never']]);
  const asks = (answer: string | null) => operator.runs(['restore', path.join(place, old)], [...operator.signIn(), [/^Recovery key/, key], [/Type yes to do it/, answer]]);
  for (const answer of ['y', null]) {
    const left = await asks(answer);
    assert.deepEqual([left.exitCode, left.err], [1, 'twarrant restore: nothing was opened or changed']);
    assert.match(left.seen, /^Changes +web-01: another DB_PASSWORD$[^]*^LOSES +db-01, here now and not in the copy$/m);
  }
  await operator.unlocks('claude');
  const done = await asks(' YES ');
  assert.equal(done.exitCode, 0, done.err);
  assert.match(done.seen, /This LOCKS first\./);
  const audit = (await twarrant(folder, 'audit')).out.join('\n');
  assert.match(audit, /backup switched on[^]*backup brought back: it replaced all servers and secrets/);
  assert.match((await twarrant(folder, 'notices')).out.join('\n'), /! {2}backup brought back[^\n]*If that was not you/);
});

it('a folder that is gone takes nothing back, and the next unlock makes up for it', async (t) => {
  const { operator, place, adds, switchesOn, copies } = await setUp(t);
  await switchesOn();
  renameSync(place, `${place}-away`);
  const added = await adds('web-01');
  assert.deepEqual([added.exitCode, /web-01 is added/.test(added.out)], [0, true]);
  assert.match(added.err, /^NO BACKUP of this state: the folder is not there/);
  renameSync(`${place}-away`, place);
  const opened = await operator.unlocks('claude');
  assert.match(opened.out, /\nBackup written\.$/);
  assert.deepEqual(copies().map((name) => name.slice(21, 27)), ['000001', '000002']);
  for (const name of copies()) rmSync(path.join(place, name));
  assert.match((await operator.unlocks('claude')).out, /Backup written/, 'also when somebody has deleted it');
  assert.doesNotMatch((await operator.unlocks('claude')).out, /Backup/);
  const off = await operator.runs(['backup', 'off'], [...operator.signIn(), [/^From now on no change goes to/, '']]);
  assert.equal(off.exitCode, 0, off.err);
  assert.match((await operator.unlocks('claude')).seen, /^NO BACKUP +of your servers/m);
});

it('refuses a place that is none, before anybody signs in', async (t) => {
  const { operator, folder, place, adds, switchesOn } = await setUp(t);
  await adds('web-01');
  const file = path.join(temporaryFolder().path, 'a-file');
  writeFileSync(file, 'hello');
  for (const [args, why] of [[['backup', 'on', path.join(folder.path, 'vault')], /folder of TaskWarrant itself/], [['backup', 'on', file], /no folder|not there/], [['backup', 'on', path.join(file, 'deep', 'er')], /folder/], [['restore', path.join(file, 'x')], /nothing|no folder/], [['restore', path.dirname(file)], /there is no copy in/]] as const) {
    const { exitCode, err } = await operator.runs(args, []);
    assert.equal(exitCode, 1, args.join(' '));
    assert.match(err, why);
  }
  const { key } = await switchesOn();
  const no = await operator.runs(['restore', file], [...operator.signIn(), [/^Recovery key/, key]]);
  assert.match(no.err, /that is no backup of TaskWarrant/);
  const again = await operator.runs(['backup', 'on', place], operator.signIn());
  assert.match(again.out, /with the same recovery key\.\nBackup written\.$/);
  assert.match((await switchesOn('--new-key')).out, /only the key from before opens them/);
  for (const args of [['backup', 'on'], ['backup', 'of'], ['backup', 'on', 'a', 'b'], ['backup', 'off', '--new-key'], ['restore'], ['secrets', 'ends', 'DB_PASSWORD', 'web-01'], ['secrets', 'ends', 'DB_PASSWORD', '2020-01-01', 'web-01']]) assert.equal((await operator.runs(args, [])).exitCode, 2, args.join(' '));
});

it('says when a secret ends, and says so again until it has another end', async (t) => {
  const { operator, folder, adds } = await setUp(t);
  for (const name of ['web-01', 'web-02', 'db-01']) await adds(name);
  const set = await operator.runs(['secrets', 'set', 'DB_PASSWORD', 'web-01', 'web-02'], [...operator.signIn(), VALUE, [UNTIL, ''], [UNTIL, '2020-01-01'], [UNTIL, '5d']]);
  assert.match(set.seen, /Write a day such as[^]*That day is over already/);
  assert.match(set.out, new RegExp(`DB_PASSWORD is set for web-01, web-02\\. It ends on ${inDays(5)}\\.`));
  const opened = await operator.unlocks('claude');
  assert.match(opened.seen, new RegExp(`^SECRET ENDS +DB_PASSWORD ends in 5 days, on ${inDays(5)}, on web-01, web-02$`, 'm'));
  assert.match((await twarrant(folder, 'servers')).out.join('\n'), new RegExp(`^web-01 +no login +DB_PASSWORD \\(until ${inDays(5)}\\)$`, 'm'));
  const later = await operator.runs(['secrets', 'ends', 'DB_PASSWORD', 'never', 'web-01'], operator.signIn());
  assert.deepEqual([later.exitCode, later.out], [0, 'DB_PASSWORD keeps its value on web-01. It has no end.']);
  assert.match((await operator.unlocks('claude')).seen, /^SECRET ENDS +[^\n]* on web-02$/m);
  assert.match((await operator.runs(['secrets', 'ends', 'DB_PASSWORD', '90d', 'db-01'], operator.signIn())).err, /db-01 has no DB_PASSWORD/);
});
