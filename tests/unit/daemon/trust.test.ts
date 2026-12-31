/** `twarrant trust`, `untrust` and `scripts` against `twarrantd` in this process, with a repository on the disk. */
import assert from 'node:assert/strict';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { it } from 'node:test';

import { scriptText } from '../core/scripts/support.ts';
import { temporaryFolder } from '../local/support.ts';
import { atWork } from './sign-in.support.ts';
import { twarrant } from './support.ts';

const ENTER = [/^Enter trusts it, s skips it/, ''] as const;
const CLOSED = 'No agent can run that yet: "twarrant unlock" opens it.';
const SKIP = [/^Enter trusts it, s skips it/, 's'] as const;

function repository() {
  const place = path.join(temporaryFolder().path, 'scripts');
  mkdirSync(place);
  const write = (name: string, options: Parameters<typeof scriptText>[0] = {}) => {
    writeFileSync(path.join(place, `${name}.sh`), scriptText({ name, ...options }));
  };
  return { place, write };
}

it('reads first, signs in last, and trusts what was accepted', async (t) => {
  const { folder, operator } = await atWork(t);
  const { place, write } = repository();
  for (const name of ['a', 'b', 'c']) write(name, { body: `echo body of ${name}` });
  const { exitCode, out, seen, err } = await operator.runs(['trust', place], [ENTER, SKIP, [/^Enter trusts it/, 'yes'], ENTER, ...operator.signIn()]);
  assert.deepEqual([exitCode, out, err], [0, `Trusted: a, c. ${CLOSED}`, '']);
  assert.match(seen, /--- b \(2 of 3\) ---[^]*echo body of b[^]*Script {9}b, NEW[^]*Agents see all that it prints\.[^\n]*\nEnter trusts it[^]*Sign in to trust a, c\.[^]*Password: hidden/);
  const listed = await twarrant(folder, 'scripts');
  assert.deepEqual(listed.out.map((line) => line.replace(/\d{4}-\d\d-\d\d \d\d:\d\d/, 'WHEN')), ['a  WHEN  reads    Which disks are nearly full', 'c  WHEN  reads    Which disks are nearly full']);
  assert.deepEqual((await twarrant(folder, 'scripts', place)).out.map((line) => line.split(/ +/).slice(0, 2)), [['trusted', 'a'], ['NEW', 'b'], ['trusted', 'c']]);
  const { out: told } = await twarrant(folder, 'notices');
  assert.match(told.join('\n'), /! {2}scripts trusted: a, c\. If that was not you/);
  assert.match((await twarrant(folder, 'audit')).out.join('\n'), /scripts trusted: a \([0-9a-f]{12}\), c \(/);
});

it('shows of a changed one what changed, and nothing when nothing did', async (t) => {
  const { folder, operator } = await atWork(t);
  const { place, write } = repository();
  write('a', { body: 'echo one' });
  await operator.runs(['trust', place], [ENTER, ...operator.signIn()]);
  const again = await operator.runs(['trust', place], []);
  assert.deepEqual([again.exitCode, again.err], [1, 'twarrant trust: there is nothing new to trust. nothing was opened or changed']);
  write('a', { body: 'echo two', more: ['# secret: API_KEY'] });
  assert.match((await twarrant(folder, 'scripts', place)).out.join(''), /^CHANGED/);
  const { exitCode, seen } = await operator.runs(['trust', path.join(place, 'a.sh')], [ENTER, ...operator.signIn()]);
  assert.equal(exitCode, 0);
  assert.match(seen, /- {5}6 {2}echo one\n\+ {5}7 {2}echo two[^]*a, CHANGED[^]*API_KEY \(NEW\)/);
  assert.match((await twarrant(folder, 'scripts', place)).out.join(''), /^trusted/);
});

it('a copy that somebody changed is told, and read again as a whole', async (t) => {
  const { folder, operator } = await atWork(t);
  const { place, write } = repository();
  write('a');
  await operator.runs(['trust', place], [ENTER, ...operator.signIn()]);
  const copies = path.join(folder.path, 'scripts');
  const { out } = await twarrant(folder, 'scripts', '--json');
  const { checksum } = JSON.parse(out[0] ?? '') as { checksum: string };
  assert.equal(readdirSync(copies).length, 3, 'a copy, the list, and which list it is');
  writeFileSync(path.join(copies, checksum), 'something else');
  assert.match((await twarrant(folder, 'scripts')).out.join(''), /UNREADABLE: trust it again/);
  const { exitCode, seen } = await operator.runs(['trust', place], [ENTER, ...operator.signIn()]);
  assert.equal(exitCode, 0);
  assert.match(seen, / {6}1 {2}#!\/usr\/bin\/env bash[^]*the version that you trusted\. Our copy of that is gone/);
  assert.match((await twarrant(folder, 'scripts')).out.join(''), /reads/);
});

it('whoever makes the command compare with another list trusts nothing', async (t) => {
  const { folder, operator } = await atWork(t);
  const { place, write } = repository();
  write('a', { body: 'echo old' });
  await operator.runs(['trust', place], [ENTER, ...operator.signIn()]);
  write('a', { body: 'echo harmful' });
  // As if there had never been one: then all of it is shown as new. Or, with a list of their own, only a small change.
  writeFileSync(path.join(folder.path, 'scripts', 'list'), 'nothing');
  const { exitCode, err } = await operator.runs(['trust', place], [ENTER, ...operator.signIn()]);
  assert.equal(exitCode, 1);
  assert.match(err, /a: another version counts than the one that you compared it with/);
});

it('names what is wrong and goes on with the others; two of one name are both wrong', async (t) => {
  const { operator } = await atWork(t);
  const { place, write } = repository();
  write('good');
  write('bad', { more: ['# timeout: 5'] });
  write('one', { name: 'same' });
  write('two', { name: 'same' });
  const { exitCode, out, seen } = await operator.runs(['trust', place], [ENTER, ...operator.signIn()]);
  assert.deepEqual([exitCode, out], [0, `Trusted: good. ${CLOSED}`]);
  assert.match(seen, /WRONG {2}[^\n]*bad\.sh\n {7}line 5: expected one of twarrant, about/);
  assert.equal(seen.match(/a name that no other script here has/g)?.length, 2);
});

it('stopping, skipping everything or finding nothing trusts nothing', async (t) => {
  const { folder, operator } = await atWork(t);
  const { place, write } = repository();
  const nothing = await operator.runs(['trust', place], []);
  assert.match(nothing.err, /there is no script for TaskWarrant/);
  write('a');
  const [stopped, skipped, gone] = [await operator.runs(['trust', place], [[/^Enter trusts it/, null]]), await operator.runs(['trust', place], [SKIP]), await operator.runs(['trust', `${place}x`], [])];
  assert.deepEqual([stopped.exitCode, skipped.exitCode, gone.exitCode], [1, 1, 1]);
  assert.match(skipped.err, /all were skipped, and nothing was opened or changed/);
  assert.match(gone.err, /there is no such file or folder/);
  assert.match((await twarrant(folder, 'scripts')).out.join(''), /no script is trusted yet/);
  assert.equal((await operator.runs(['trust'], [])).exitCode, 2);
});

it('untrust takes them away by their names', async (t) => {
  const { folder, operator } = await atWork(t);
  const { place, write } = repository();
  for (const name of ['a', 'b']) write(name);
  await operator.runs(['trust', place], [ENTER, ENTER, ...operator.signIn()]);
  const wrong = await operator.runs(['untrust', 'a', 'x'], operator.signIn());
  assert.match(wrong.err, /not all of these are trusted/);
  const { exitCode, out } = await operator.runs(['untrust', 'a'], operator.signIn());
  assert.deepEqual([exitCode, out], [0, 'No longer trusted: a. Where one was running, it was told to stop.']);
  assert.match((await twarrant(folder, 'scripts')).out.join('\n'), /^b /);
  for (const args of [[], ['../a']]) assert.equal((await operator.runs(['untrust', ...args], [])).exitCode, 2);
});

it('a long script is shown in parts, and each has to be passed', async (t) => {
  const { operator } = await atWork(t);
  const { place, write } = repository();
  write('long', { body: Array.from({ length: 900 }, (_, at) => `echo ${at}`).join('\n') });
  const goesOn = [/^Enter goes on after \d+ of 9\d\d rows, s skips/, ''] as const;
  assert.equal((await operator.runs(['trust', place], [goesOn, [/^Enter goes on/, 's']])).exitCode, 1);
  const { exitCode, left } = await operator.runs(['trust', place], [goesOn, goesOn, ENTER, ...operator.signIn()]);
  assert.deepEqual([exitCode, left], [0, 0]);
});

it('a summary that is very long stops on the way too, so the code stays within reach', async (t) => {
  const { operator } = await atWork(t);
  const { place, write } = repository();
  const words = Array.from({ length: 50 }, (_, at) => `${'w'.repeat(90)}${at}`).join(' ');
  write('wide', { more: Array.from({ length: 15 }, (_, at) => `# arg: a${at} one-of ${words}`) });
  const goesOn = [/^Enter goes on after \d+ of \d+ rows, s skips/, ''] as const;
  const { exitCode, seen } = await operator.runs(['trust', place, path.join(place, 'wide.sh')], [goesOn, goesOn, goesOn, ENTER, ...operator.signIn()]);
  assert.equal(exitCode, 0, 'also when it lies in two of the places');
  const last = seen.split(/Enter goes on after/).at(-1) ?? '';
  assert.ok(last.split('\n').length < 450, `${last.split('\n').length} rows`);
});

it('a damaged list is told, and replaced only after a question', async (t) => {
  const { folder, operator } = await atWork(t);
  const { place, write } = repository();
  for (const name of ['a', 'b']) write(name);
  await operator.runs(['trust', place], [ENTER, ENTER, ...operator.signIn()]);
  const copies = path.join(folder.path, 'scripts');
  writeFileSync(path.join(copies, readFileSync(path.join(copies, 'list'), 'utf8').trim()), 'damaged');
  const listed = await twarrant(folder, 'scripts');
  assert.deepEqual([listed.exitCode, listed.out], [1, []]);
  assert.match(listed.err.join(''), /is damaged, so none is trusted/);
  const there = await twarrant(folder, 'scripts', place);
  assert.deepEqual([there.exitCode, there.out.length, there.err], [1, 2, listed.err]);
  const { exitCode, out } = await operator.runs(['trust', path.join(place, 'a.sh')], [[/DAMAGED[^]*begins a new one/, ''], ENTER, ...operator.signIn()]);
  assert.deepEqual([exitCode, out], [0, `Trusted: a. ${CLOSED}`]);
});
