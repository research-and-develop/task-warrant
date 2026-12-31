/** contracts/v1/scripts.md: with files on the disk, a person who types, and a real browser. */
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

import type { JsonObject } from '../lib/matching.ts';
import { openTab } from './lib/browser.ts';
import { place, placeWithPage } from './lib/service-process.ts';

interface Case {
  readonly case: string;
  readonly script: readonly string[];
  readonly is?: JsonObject;
  readonly wrong?: readonly number[];
}
const { cases } = JSON.parse(readFileSync(new URL('../fixtures/v1/scripts.json', import.meta.url), 'utf8')) as { cases: readonly Case[] };

const lines = (text: string): JsonObject[] => text.split('\n').filter((line) => line !== '').map((line) => JSON.parse(line) as JsonObject);
const script = (name: string, ...rest: string[]) => ['#!/usr/bin/env bash', `# twarrant: ${name}`, '# about: Which disks are nearly full', '# changes: nothing', ...rest, ''].join('\n');

/** Files beside the folder of the service, so that they go with it. */
function repository(folder: string) {
  const at = path.join(folder, '..', 'scripts');
  mkdirSync(at, { recursive: true });
  return { at, write: (name: string, text: string) => { writeFileSync(path.join(at, name), text); } };
}

describe('scripts contract v1', { concurrency: 4 }, () => {
  it('says of every case of the fixture what it says of itself, or where it is wrong', (t) => {
    const { folder, twarrant } = place(t);
    const { at, write } = repository(folder);
    for (const [index, { case: name, script: text, is, wrong }] of cases.entries()) {
      write(String(index), text.map((line) => `${line}\n`).join(''));
      const { exitCode, stdout, stderr } = twarrant('scripts', path.join(at, String(index)), '--json');
      const [line = {}] = lines(stdout);
      assert.deepEqual([exitCode, stderr], [wrong === undefined ? 0 : 1, ''], name);
      if (wrong === undefined) assert.deepEqual(Object.fromEntries(Object.keys(is ?? {}).map((key) => [key, line[key]])), is, name);
      else assert.deepEqual([line['state'], (line['problems'] as JsonObject[]).map((problem) => problem['line'])], ['wrong', wrong], name);
    }
    assert.equal(lines(twarrant('scripts', at, '--json').stdout).length, cases.length);
  });

  it('is read, trusted, changed, compared and taken away, also over a restart', async (t) => {
    const { folder, twarrant, service, person } = place(t);
    const { at, write } = repository(folder);
    const first = service();
    await first.ready;
    await person.setsUp();
    write('a.sh', script('disk-report', '# secret: DB_PASSWORD', '', 'df -h'));
    write('b.sh', script('other', '', 'true'));
    const typing = person.runs('trust', at);
    const shown = await typing.shows('Enter trusts it');
    assert.match(shown, /1 {2}#!\/usr\/bin\/env bash\n[^]*7 {2}df -h\n[^]*Script +disk-report, NEW\n[^]*Gets secrets +DB_PASSWORD\s+Changes +nothing, it says\n/);
    // Whoever changes it now is too late: what was shown is what counts.
    write('a.sh', script('disk-report', '# secret: DB_PASSWORD', '', 'df -h; harm'));
    typing.type('\r');
    await typing.shows('Enter trusts it');
    typing.type('s\r');
    await person.signsIn(typing);
    const { exitCode, output } = await typing.ended;
    assert.equal(exitCode, 0, output);
    assert.match(output, /Trusted: disk-report\./);
    assert.deepEqual(lines(twarrant('scripts', at, '--json').stdout).map(({ name, state }) => [name, state]), [['disk-report', 'changed'], ['other', 'new']]);
    first.child.kill('SIGKILL');
    await first.ended;
    await service().ready;
    const [trusted = {}] = lines(twarrant('scripts', '--json').stdout);
    assert.deepEqual([trusted['name'], trusted['state'], trusted['secrets']], ['disk-report', 'trusted', ['DB_PASSWORD']]);
    const again = person.runs('trust', path.join(at, 'a.sh'));
    // Sometimes winpty puts empty rows in between.
    assert.match(await again.shows('Enter trusts it'), /- +7 {2}df -h\s+\+ +7 {2}df -h; harm\n[^]*disk-report, CHANGED/);
    again.type('\u{3}');
    assert.match((await again.ended).output, /nothing was opened or changed/);
    const away = person.runs('untrust', 'disk-report');
    await person.signsIn(away);
    assert.match((await away.ended).output, /No longer trusted: disk-report\./);
    assert.deepEqual(twarrant('scripts', '--json'), { exitCode: 0, stdout: '', stderr: '' });
    const events = lines(twarrant('audit', '--json').stdout).filter(({ event }) => event === 'scripts_changed');
    assert.deepEqual(events.map(({ what, scripts }) => [what, (scripts as JsonObject[])[0]?.['name']]), [['trusted', 'disk-report'], ['untrusted', 'disk-report']]);
  });

  it('on the page it takes the words of the terminal', async (t) => {
    const { folder, twarrant, service, person } = placeWithPage(t, '0');
    const { at, write } = repository(folder);
    const [, tab] = await Promise.all([service().ready, openTab(t)]);
    await person.setsUp();
    write('a.sh', script('a'));
    const typing = person.runs('trust', at);
    await typing.shows('Enter trusts it');
    typing.type('\r');
    const { link, words } = await person.asksForPage(typing);
    await tab.ask('Page.navigate', { url: link });
    await tab.until("document.activeElement?.id === 'typed'");
    assert.equal(await tab.js("document.getElementById('about').textContent"), 'Sign in to trust the scripts that you have read');
    for (const text of [words, person.password, person.code()]) {
      await tab.type(text);
      await tab.press('Enter');
    }
    await tab.says('Signed in');
    const { exitCode, output } = await typing.ended;
    assert.equal(exitCode, 0, output);
    assert.equal(lines(twarrant('scripts', '--json').stdout).length, 1);
  });

  it('without a service or a terminal nothing is trusted', (t) => {
    const { folder, twarrant } = place(t);
    const { at, write } = repository(folder);
    write('a.sh', script('a'));
    assert.equal(twarrant('trust', at).exitCode, 1);
    assert.equal(twarrant('trust').exitCode, 2);
    assert.equal(twarrant('scripts', path.join(at, 'gone')).exitCode, 1);
    assert.equal(twarrant('scripts', at, at).exitCode, 2);
  });
});
