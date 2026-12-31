/** contracts/v1/notices.md, with a service, a person who types and a window that stays open. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { describe, it, type TestContext } from 'node:test';

import type { JsonObject } from '../lib/matching.ts';
import { askOver } from '../lib/mcp-cases.ts';
import { commandUnderTest, emptyEnvironment } from './lib/executable.ts';
import { place, type Place } from './lib/service-process.ts';

const PATIENCE_MS = 15_000;

/** `twarrant notices --follow`, and what it has told so far. */
function follows(t: Pick<TestContext, 'after'>, { folder }: Place, ...args: string[]) {
  const [executable, ...first] = commandUnderTest();
  const child = spawn(executable, [...first, 'notices', '--follow', ...args, '--data', folder], { cwd: tmpdir(), env: emptyEnvironment(), stdio: ['ignore', 'pipe', 'pipe'] });
  const ended = new Promise<number | null>((resolve) => void child.once('close', resolve));
  t.after(async () => {
    child.kill('SIGKILL');
    await ended;
  });
  const state = { text: '' };
  const looking = new Set<() => void>();
  for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', (text: string) => {
    state.text += text;
    for (const look of [...looking]) look();
  });
  const says = (wanted: RegExp) => new Promise<string>((resolve, reject) => {
    const giveUp = setTimeout(() => { reject(new Error(`never ${String(wanted)}:\n${state.text}`)); }, PATIENCE_MS);
    const look = () => {
      if (!wanted.test(state.text)) return;
      clearTimeout(giveUp);
      looking.delete(look);
      resolve(state.text);
    };
    looking.add(look);
    look();
  });
  return { child, says, ended, state };
}

const lines = (text: string): JsonObject[] => text.split('\n').filter((line) => line !== '').map((line) => JSON.parse(line) as JsonObject);

describe('notices contract v1', { concurrency: 3 }, () => {
  it('without a service and before there is a log', (t) => {
    const here = place(t);
    assert.deepEqual(here.twarrant('notices'), { exitCode: 0, stdout: 'nothing to tell\n', stderr: '' });
    assert.deepEqual(here.twarrant('notices', '--json'), { exitCode: 0, stdout: '', stderr: '' });
  });

  it('an open window tells of refusals, a wrong code and a lock, and the next unlock says that there was something', async (t) => {
    const here = place(t, 'a');
    const window = follows(t, here);
    await window.says(/^nothing to tell\r?\nWaiting for new ones/);
    await here.openFor('a');
    await window.says(/ !  sign-in set up[^]*    opened for a until [^\n]*, signed in with a (?:RECOVERY CODE|code)/);
    const ask = await askOver(here.agent('a'), 'modern');
    for (let n = 0; n < 3; n++) await ask('plan', { script: 'disk-report', target: 'web-99', arguments: { limit: 80 } });
    await window.says(/    a was refused[^\n]*: target not covered/);
    const typing = here.person.runs('unlock');
    await here.person.signsIn(typing, '000000');
    await typing.shows('is wrong');
    await window.says(/ !  wrong code WITH THE RIGHT PASSWORD\. If that was not you: twarrant password/);
    typing.type('\u{3}');
    await typing.ended;
    assert.equal(here.twarrant('lock').exitCode, 0);
    await window.says(/    locked/);
    assert.equal(window.state.text.includes('\u{7}'), false, 'no bell where no terminal is');

    const told = lines(here.twarrant('notices', '--json').stdout);
    assert.deepEqual(told.map(({ kind }) => kind), ['sign_in_changed', 'scripts_changed', 'servers_changed', 'session_opened', 'refused', 'sign_in_failed', 'session_closed']);
    assert.deepEqual([told[4]?.['client'], told[4]?.['count'], told[4]?.['reasons'], told[5]?.['important']], ['a', 3, ['target_not_covered'], true]);
    assert.deepEqual(lines(here.twarrant('notices', '--json', '--last', '5').stdout), [told[0], told[1], told[2], told[5], told[6]], 'what is important stays');

    const shown = (await here.person.unlocks()).replaceAll('\n', ' ');
    assert.match(shown, /Last unlock +\d{4}-\d\d-\d\d \d\d:\d\d, signed in with a (?:RECOVERY CODE|code) +Since then +2 notices, 1 IMPORTANT: twarrant notices/);
  });

  it('a service that was killed is told by the next start', async (t) => {
    const here = place(t);
    const first = here.service();
    await first.ready;
    const window = follows(t, here, '--json');
    first.child.kill('SIGKILL');
    await first.ended;
    await here.service().ready;
    const [notice] = lines(await window.says(/\n/));
    assert.deepEqual([notice?.['kind'], notice?.['important']], ['service_killed', true]);
    assert.deepEqual(lines(here.twarrant('notices', '--json').stdout), [notice]);
  });

  it('ends once nobody reads it any more', async (t) => {
    const here = place(t);
    const window = follows(t, here, '--json');
    window.child.stdout.destroy();
    await once(window.child.stdout, 'close');
    const first = here.service();
    await first.ready;
    first.child.kill('SIGKILL');
    await first.ended;
    await here.service().ready;
    assert.equal(await window.ended, 0);
  });
});
