/** `twarrant try` with a script that was really trusted, and a runner that only says what it was asked for. */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { it, type TestContext } from 'node:test';

import { main } from '../../../src/cli/main.ts';
import type { ScriptRun } from '../../../src/core/scripts/ended.ts';
import type { Order } from '../../../src/runner/index.ts';
import { bufferIo, printing } from '../cli/buffer-io.ts';
import { scriptText } from '../core/scripts/support.ts';
import { temporaryFolder } from '../local/support.ts';
import { atWork } from './sign-in.support.ts';

const RAN = { ended: 'by_itself', exitCode: 0, output: 'one\n\ttwo\r\n', errors: 'warning\n', isAllGone: true, isRemoved: true } as const;

async function trusted(t: Pick<TestContext, 'after'>) {
  const { folder, operator } = await atWork(t);
  const file = path.join(temporaryFolder().path, 'a.sh');
  writeFileSync(file, scriptText({ name: 'a', more: ['# secret: DB_PASSWORD', '# minutes: 5', '# arg: limit number 1 9', '# arg: service name'] }));
  await operator.runs(['trust', file], [[/^Enter trusts it/, ''], ...operator.signIn()]);
  const orders: (Order & { readonly folder: string })[] = [];
  const tries = async (args: readonly string[], ran: ScriptRun = RAN) => {
    const io = bufferIo();
    const exitCode = await main(['try', ...args, '--data', folder.path], {
      ...printing(io), interrupted: () => new AbortController().signal, runScript: async (order, at) => { orders.push({ ...order, folder: at }); return ran; },
    });
    return { exitCode, out: io.stdout, err: io.stderr.join('\n') };
  };
  return { folder, orders, tries };
}

it('runs what is trusted, and keeps what the script printed apart from what we say', async (t) => {
  const { folder, orders, tries } = await trusted(t);
  const { exitCode, out, err } = await tries(['a', 'limit=5', 'service=nginx', '--target', 'web-01']);
  assert.deepEqual([exitCode, out], [0, ['one', '    two']]);
  assert.match(err, /^a on web-01, with made-up secrets: DB_PASSWORD\. It has 5 minutes, and Ctrl\+C stops it\.\nwarning\na ended with exit code 0\. It took \d+\.\d s\.$/);
  assert.deepEqual(orders.map(({ script, secretOf, loginTo, ...order }) => [script.header.name, secretOf('web-01', 'DB_PASSWORD')?.startsWith('made-up-DB_PASSWORD-'), loginTo('web-01'), order]), [['a', true, null, { target: 'web-01', args: { limit: 5, service: 'nginx' }, folder: path.join(folder.path, 'runs') }]]);
});

it('says how it ended, and only a good end is a good exit code', async (t) => {
  const { tries } = await trusted(t);
  const cases: readonly (readonly [ScriptRun, RegExp])[] = [
    [{ ...RAN, exitCode: 3 }, /ended with exit code 3/],
    [{ ...RAN, exitCode: null }, /was ended from outside/],
    [{ ...RAN, ended: 'stopped', exitCode: null }, /a was stopped\./],
    [{ ...RAN, ended: 'timed_out', exitCode: null }, /stopped after 5 minutes/],
    [{ ...RAN, ended: 'too_much_output', exitCode: null }, /more than 1 MiB/],
    [{ ...RAN, isAllGone: false }, /WARNING: something that it started may still be running/],
    [{ ...RAN, isRemoved: false }, /WARNING: its folder could not be removed/],
    [{ ended: 'not_started', why: 'no_secret' }, /not started: there is no value/],
    [{ ended: 'not_started', why: 'no_program' }, /not installed/],
    [{ ended: 'not_started', why: 'no_folder' }, /can't be made/],
    [{ ended: 'not_started', why: 'no_stop' }, /so none is started/],
  ];
  for (const [ran, expected] of cases) {
    const { exitCode, err } = await tries(['a', 'limit=5', 'service=nginx'], ran);
    assert.deepEqual([exitCode, expected.test(err)], [1, true], err);
  }
});

it('starts nothing for a wrong argument, a script that isn\'t trusted, or a copy that was changed', async (t) => {
  const { folder, orders, tries } = await trusted(t);
  for (const args of [[], ['a'], ['a', 'limit=5'], ['a', 'limit=50', 'service=x'], ['a', 'limit=5', 'service=DB_PASSWORD'], ['a', 'limit=5', 'limit=6', 'service=x'], ['a', 'limit=5', 'service=x', 'more=1'], ['a', 'limit=5', 'service=x', '=1'], ['a', 'limit=5', 'service=x', '--target', 'WEB']]) {
    assert.equal((await tries(args)).exitCode, 2, args.join(' '));
  }
  assert.match((await tries(['b'])).err, /no script of this name is trusted/);
  const copies = path.join(folder.path, 'scripts');
  const listed = readFileSync(path.join(copies, 'list'), 'utf8').trim();
  for (const name of readdirSync(copies)) if (name !== 'list' && name !== listed) writeFileSync(path.join(copies, name), 'other');
  assert.match((await tries(['a', 'limit=5', 'service=x'])).err, /gone or was changed, so it doesn't run/);
  for (const name of readdirSync(copies)) if (name !== 'list') writeFileSync(path.join(copies, name), 'other');
  assert.match((await tries(['a', 'limit=5', 'service=x'])).err, /damaged, so none is trusted/);
  assert.deepEqual(orders, []);
});
