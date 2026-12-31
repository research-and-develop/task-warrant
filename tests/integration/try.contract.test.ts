/** `twarrant try` from outside: contracts/v1/scripts.md, section Running. With real scripts, and a real terminal for Ctrl+C. */
import assert from 'node:assert/strict';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { it } from 'node:test';

import { place } from './lib/service-process.ts';

const lines = (name: string, more: readonly string[], body: readonly string[]) => ['#!/usr/bin/env bash', `# twarrant: ${name}`, '# about: Only for a test', '# changes: nothing', ...more, '', ...body, ''].join('\n');

it('a trusted script runs with made-up secrets that nobody sees, and Ctrl+C ends all of it', async (t) => {
  const { folder, twarrant, service, person } = place(t);
  const at = path.join(folder, '..', 'scripts');
  const beat = path.join(folder, '..', 'beat');
  mkdirSync(at, { recursive: true });
  writeFileSync(path.join(at, 'good.sh'), lines('good', ['# secret: DB_PASSWORD', '# arg: count number 1 5'], ['echo "on $TWARRANT_TARGET, $ARG_COUNT times, ${#DB_PASSWORD} letters"', 'echo "the password is $DB_PASSWORD"', 'echo "$DB_PASSWORD" | base64 >&2', 'exit 4']));
  writeFileSync(path.join(at, 'long.sh'), lines('long', [], [`bash -c 'while :; do date +%s%N > "${beat.replaceAll('\\', '/')}"; sleep 0.05; done' > /dev/null 2>&1 &`, 'while :; do sleep 0.1; done']));
  const running = service();
  await running.ready;
  await person.setsUp();
  const typing = person.runs('trust', at);
  for (const _ of ['good', 'long']) {
    await typing.shows('Enter trusts it');
    typing.type('\r');
  }
  await person.signsIn(typing);
  assert.equal((await typing.ended).exitCode, 0);
  // It needs no service.
  running.child.kill('SIGKILL');
  await running.ended;

  const { exitCode, stdout, stderr } = twarrant('try', 'good', 'count=3', '--target', 'web-01');
  assert.equal(exitCode, 1, stderr);
  assert.match(stdout, /^on web-01, 3 times, \d\d letters\nthe password is \[DB_PASSWORD\]\n$/);
  assert.match(stderr, /\[DB_PASSWORD\][^]*good ended with exit code 4\./);
  assert.ok(!`${stdout}${stderr}`.includes('made-up-DB'), stdout);
  assert.equal(twarrant('try', 'good', 'count=6').exitCode, 2);
  assert.equal(twarrant('try', 'other').exitCode, 1);

  const long = person.runs('try', 'long');
  const content = () => { try { return readFileSync(beat, 'utf8'); } catch { return ''; } };
  await t.waitFor(() => { assert.notEqual(content(), ''); }, { timeout: 20_000 });
  long.type('\u{3}');
  const { exitCode: stopped, output } = await long.ended;
  assert.deepEqual([stopped, /long was stopped\./.test(output)], [1, true], output);
  const last = content();
  await assert.rejects(t.waitFor(() => { assert.notEqual(content(), last); }, { timeout: 600 }));
  assert.deepEqual(readdirSync(path.join(folder, 'runs')), []);
});
