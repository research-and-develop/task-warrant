/** Agents and real scripts that a person trusted: what goes on, and what ends. Every script writes that it is alive. */
import assert from 'node:assert/strict';
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it, type TestContext } from 'node:test';

import type { Ask } from '../lib/jobs-cases.ts';
import type { JsonObject } from '../lib/matching.ts';
import { askOver } from '../lib/mcp-cases.ts';
import { place } from './lib/service-process.ts';

const PATIENCE = { timeout: 30_000 };
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function setUp(t: Pick<TestContext, 'after'>, ...clients: string[]) {
  const here = place(t, ...clients);
  const [scripts, alive] = ['repository', 'alive'].map((name) => path.join(here.folder, '..', name)) as [string, string];
  for (const folder of [scripts, alive]) mkdirSync(folder, { recursive: true });
  /** Prints its version, and then grows a file of its own until something ends it. */
  const write = (name: string, version: string) => {
    const file = `"${alive.replaceAll('\\', '/')}/${name}-$$"`;
    writeFileSync(path.join(scripts, `${name}.sh`), ['#!/usr/bin/env bash', `# twarrant: ${name}`, '# about: Only for a test', '# changes: nothing', '# minutes: 5', '', `echo "${version}"`, `while :; do printf x >> ${file}; sleep 0.4; done`, ''].join('\n'));
  };
  const sizes = () => readdirSync(alive).map((name) => `${name} ${statSync(path.join(alive, name)).size}`);
  return { ...here, scripts, write, trusts: (count: number) => here.person.trusts(scripts, count), sizes, running: () => readdirSync(alive).length };
}

const call = (script: string) => ({ script, target: 'web-01', arguments: {} });
const planned = async (ask: Ask, script: string): Promise<JsonObject> => ({ plan_id: (await ask('plan', call(script)))['plan_id'] ?? '' });
const started = async (ask: Ask, script: string): Promise<JsonObject> => ask('run', await planned(ask, script));
const jobOf = (answer: JsonObject | undefined): JsonObject => ({ job_id: answer?.['job_id'] ?? '' });

/** Nothing writes any more. */
async function assertStill(sizes: () => readonly string[]): Promise<void> {
  const before = sizes();
  await sleep(1_500);
  assert.deepEqual(sizes(), before);
}

describe('agents and real scripts', { concurrency: 2 }, () => {
  it('32 run at once for two agents, the next is told so, and one lock ends all of them', async (t) => {
    const { write, trusts, openFor, agent, twarrant, sizes, running, folder } = setUp(t, 'a', 'b');
    write('wait', 'one');
    await openFor('a', 'b');
    await trusts(1);
    const asks = await Promise.all(['a', 'b'].map(async (client) => askOver(agent(client), 'modern')));
    const answers = (await Promise.all(asks.map(async (ask) => {
      const own = [];
      for (let count = 0; count < 17; count++) own.push(await started(ask, 'wait'));
      return own;
    }))).flat();
    assert.deepEqual(answers.map(({ status }) => status).sort(), [...Array(2).fill('busy'), ...Array(32).fill('running')]);
    await t.waitFor(() => { assert.equal(running(), 32); }, PATIENCE);
    assert.match(twarrant('status').stdout, /jobs +32 running/);
    assert.equal(twarrant('lock').exitCode, 0);
    assert.match(twarrant('status').stdout, /jobs +0 running/);
    await assertStill(sizes);
    assert.deepEqual(readdirSync(path.join(folder, 'runs')), []);
    assert.equal(twarrant('audit', '--json', '--unconfirmed').stdout, '');
  });

  it('a service that is killed takes its scripts with it', async (t) => {
    const { write, trusts, openFor, agent, twarrant, sizes, running } = setUp(t, 'a');
    write('wait', 'one');
    const service = await openFor('a');
    await trusts(1);
    const ask = await askOver(agent('a'), 'modern');
    for (let count = 0; count < 3; count++) assert.equal((await started(ask, 'wait'))['status'], 'running');
    await t.waitFor(() => { assert.equal(running(), 3); }, PATIENCE);
    service.child.kill('SIGKILL');
    await service.ended;
    // The one that watches the service needs a moment to notice.
    await sleep(1_500);
    await assertStill(sizes);
    assert.equal(twarrant('audit', '--json', '--unconfirmed').stdout.trimEnd().split('\n').length, 3);
  });

  it('a new version counts for the next plan, what runs ends as it began, and untrust ends it', async (t) => {
    const { write, trusts, openFor, agent, person, sizes, running } = setUp(t, 'a');
    write('wait', 'one');
    await openFor('a');
    assert.match(await trusts(1), /Trusted: wait\. Open right now for a\./);
    const ask = await askOver(agent('a'), 'modern');
    const early = await planned(ask, 'wait');
    const old = await started(ask, 'wait');
    await t.waitFor(() => { assert.equal(running(), 1); }, PATIENCE);
    write('wait', 'two');
    await trusts(1);
    assert.deepEqual(await ask('run', early), { status: 'outdated' });
    const next = await started(ask, 'wait');
    assert.notEqual(next['version'], old['version']);
    await t.waitFor(() => { assert.equal(running(), 2); }, PATIENCE);
    assert.equal((await ask('cancel', jobOf(old)))['status'], 'cancelling');
    const ended = await ask('status', jobOf(old));
    assert.deepEqual([ended['status'], ended['output'], ended['version'], ended['may_still_run']], ['cancelled', 'one\n', old['version'], false]);

    const away = person.runs('untrust', 'wait');
    await person.signsIn(away);
    assert.match((await away.ended).output, /No longer trusted: wait\. Where one was running, it was told to stop\./);
    const stopped = await ask('status', jobOf(next));
    assert.deepEqual([stopped['status'], stopped['output'], stopped['may_still_run']], ['cancelled', 'two\n', false]);
    await assertStill(sizes);
    assert.deepEqual(await ask('plan', call('wait')), { status: 'denied' });
  });

  it('a copy that was changed on the disk does not run', async (t) => {
    const { openFor, agent, folder, twarrant } = setUp(t, 'a');
    await openFor('a');
    const ask = await askOver(agent('a'), 'modern');
    const plan = await ask('plan', { script: 'disk-report', target: 'web-01', arguments: { limit: 5 } });
    const all = twarrant('scripts', '--json').stdout.trimEnd().split('\n').map((line) => JSON.parse(line) as JsonObject);
    const copy = path.join(folder, 'scripts', String(all.find(({ name }) => name === 'disk-report')?.['checksum']));
    writeFileSync(copy, readFileSync(copy, 'utf8').replace('Disks of', 'Harm to'));
    const job = await ask('run', { plan_id: plan['plan_id'] ?? '' });
    const { status, code, output, errors } = await ask('status', jobOf(job));
    assert.deepEqual([status, code, output, errors], ['failed', 'copy_damaged', '', '']);
  });

  it('an unlock in a real terminal can open less, and shows it', async (t) => {
    const { openFor, agent, person } = setUp(t, 'a');
    await openFor('a');
    const ask = await askOver(agent('a'), 'modern');
    const open = async () => ((await ask('scripts', {}))['scripts'] as JsonObject[]).map(({ script }) => script);
    assert.deepEqual(await open(), ['broken-report', 'disk-report', 'pack-notes', 'slow-report']);
    assert.match(await person.unlocks('--read-only'), /Scripts +3 that only read, and those that you trust later\. 1 script that\s+can change something: closed/);
    assert.deepEqual(await open(), ['broken-report', 'disk-report', 'slow-report']);
    assert.match(await person.unlocks('--only', 'pack-notes'), /Scripts +only pack-notes\s+Can change +pack-notes/);
    assert.deepEqual(await open(), ['pack-notes']);
    assert.match(await person.unlocks(), /Scripts +all 4, and those that you trust later/);
    assert.equal((await open()).length, 4);
  });
});
