/** contracts/v1/service.md, the sign-in: typed into a real terminal, on both systems. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

import { askOver } from '../lib/mcp-cases.ts';
import { PASSWORD } from './lib/person.ts';
import { place, SCRIPTS } from './lib/service-process.ts';

const disk = { script: 'disk-report', target: 'web-01', arguments: { limit: 80 } };
const LOCKED = { status: 'locked' };

describe('sign-in contract v1', { concurrency: 4 }, () => {
  it('a service starts locked; one unlock is for one of two agents; a key made later gives nothing', async (t) => {
    const { service, agent, twarrant, person } = place(t, 'a', 'b');
    await service().ready;
    const [a, b] = [await askOver(agent('a'), 'modern'), await askOver(agent('b'), 'modern')];
    assert.deepEqual([await a('scripts', {}), await b('plan', disk)], [LOCKED, LOCKED]);
    await person.setsUp();
    await person.trusts(path.join(SCRIPTS, 'disk-report.sh'));
    await person.adds('web-01');
    assert.deepEqual(await a('scripts', {}), LOCKED, 'a setup, a trusted script and a server open nothing');
    const shown = await person.unlocks('a', '--for', '2h');
    assert.match(shown.replaceAll('\n', ''), /\(2 hours\)/);
    assert.equal((await a('plan', disk))['status'], 'planned');
    assert.deepEqual([(await b('plan', disk))['status'], await b('scripts', {})], ['denied', { status: 'ok', servers: [], scripts: [], next: null }]);
    twarrant('clients', 'add', 'made-by-itself');
    const c = await askOver(agent('made-by-itself'), 'modern');
    assert.equal((await c('plan', disk))['status'], 'denied');
  });

  it('lock and unlock again without a restart, for those of the last time', async (t) => {
    const { openFor, agent, twarrant, person } = place(t, 'a', 'b');
    await openFor('a');
    const a = await askOver(agent('a'), 'modern');
    assert.equal(twarrant('lock').exitCode, 0);
    assert.deepEqual(await a('scripts', {}), LOCKED);
    assert.match(await person.unlocks(), /Opens for +a\n/);
    assert.equal((await a('plan', disk))['status'], 'planned');
  });

  it('typing ahead confirms nothing, and Ctrl+C leaves it locked and the terminal usable', async (t) => {
    const { service, twarrant, person } = place(t, 'a');
    await service().ready;
    await person.setsUp();
    const typing = person.runs('unlock', 'a');
    await person.signsIn(typing);
    typing.type('\r');
    typing.type('\r');
    await typing.shows('Enter opens it');
    assert.match(twarrant('status').stdout, /session +locked/);
    typing.type('\u{3}');
    const { exitCode, output } = await typing.ended;
    assert.equal(exitCode, 1);
    assert.match(output, /nothing was opened or changed/);
    assert.match(twarrant('status').stdout, /session +locked/);
  });

  it('what was typed is never shown, and no secret is in the folder', async (t) => {
    const { service, person, folder } = place(t, 'a');
    await service().ready;
    await person.setsUp();
    const typing = person.runs('unlock', 'a');
    const code = person.code();
    await person.signsIn(typing, code);
    await typing.shows('Enter opens it');
    typing.type('\r');
    const { output } = await typing.ended;
    const file = readFileSync(path.join(folder, 'sign-in'), 'utf8');
    for (const secret of [PASSWORD, code]) assert.equal(output.includes(secret), false);
    for (const secret of [PASSWORD, person.secret, ...person.recovery.map((one) => one.replaceAll('-', ''))]) assert.equal(file.includes(secret), false);
  });

  it('a wrong password and a wrong code get the same answer, and the log tells them apart', async (t) => {
    const { service, person, twarrant } = place(t, 'a');
    await service().ready;
    await person.setsUp();
    const typing = person.runs('unlock', 'a');
    const answers = [];
    for (const [password, code] of [['not the password at all', person.code()], [PASSWORD, '000000']] as const) {
      await typing.shows('Password:');
      typing.type(`${password}\r`);
      await typing.shows('recovery code:');
      typing.type(`${code}\r`);
      // A busy terminal on Windows may draw the question once more.
      answers.push((await typing.shows('your phone.')).trim().replace(/^\**\nCode from your app[^\n]*\n/, ''));
    }
    typing.type('\u{3}');
    assert.equal((await typing.ended).exitCode, 1);
    assert.equal(answers[0], answers[1]);
    assert.match(twarrant('audit', '--json').stdout, /"event":"sign_in_failed","reason":"wrong_password".*\n.*"reason":"wrong_code"/);
  });

  it('without a terminal every one of them fails, and asks nothing', (t) => {
    const { twarrant } = place(t);
    for (const command of [['setup'], ['unlock'], ['password'], ['second-factor'], ['second-factor', 'new'], ['second-factor', 'off'], ['second-factor', 'add', 'key'], ['second-factor', 'remove', 'app']]) {
      const { exitCode, stdout, stderr } = twarrant(...command);
      assert.deepEqual([exitCode, stdout], [1, ''], command.join(' '));
      assert.match(stderr, /^twarrant [a-z-]+: [^\n]*terminal[^\n]*\n$/);
    }
  });
});
