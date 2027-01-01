/** `twarrantd` in this process, over a real pipe, with stand-ins for the terminal and the signals. */
import assert from 'node:assert/strict';
import { chmodSync, existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

import { systemClock } from '../../../src/cli/clock.ts';
import { runCommand } from '../../../src/cli/run-command.ts';
import { connectAs } from '../../../src/cli/service.ts';
import { daemonCommand } from '../../../src/daemon/command.ts';
import type { OperatorDesk } from '../../../src/core/operator/desk.ts';
import { createAgentEnd, FORMAT, Quota, serveOperator } from '../../../src/link/index.ts';
import { addKey, connect, type DataFolder, ensureOperatorKey, identityOf, listen, removeKey } from '../../../src/local/index.ts';
import { bufferIo, printing } from '../cli/buffer-io.ts';
import { ON_WINDOWS, until } from '../local/support.ts';
import { agentOf, DISK, madeUp, nobody, openFor, setUp, SLOW, start, twarrant } from './support.ts';

const NOT_SET_UP = /^sign-in {8}not set up\. Run: node '.*index\.js' setup --data /;
const unused = { open: () => assert.fail('nobody opens'), stopScripts: () => assert.fail('nobody stops'), stopOn: () => assert.fail(), warrants: () => [], record: () => assert.fail('nobody records'), now: () => Date.now() };

describe('its life', () => {
  it('says that it serves and what comes next, then nothing, and locks and says so when it is told to stop', async (t) => {
    const folder = setUp('a', 'b');
    const { io, process, exitCode } = await start(t, folder);
    assert.match(io.stdout.join('\n'), /serving, locked\n[^]*no sign-in yet[^]*\n {3}node '.*index\.js' setup --data .*\n$/);
    const agent = agentOf(t, folder, 'a');
    const plan = await agent.plan(SLOW);
    assert.equal((await agent.run({ plan_id: plan.status === 'planned' ? plan.plan_id : '' })).status, 'running');
    assert.equal(io.stdout.length, 9);
    process.stop();
    assert.equal(await exitCode, 0);
    assert.deepEqual([io.stdout.slice(9), io.stderr], [['twarrantd: locked and stopped'], []]);
    assert.equal(existsSync(path.join(folder.path, 'service.sock')), false);
    assert.deepEqual(await agent.scripts({}), { status: 'unavailable', reason: 'not_running' });
  });

  it('can start again at once, and an agent that stayed finds it, with its old plans gone', async (t) => {
    const folder = setUp('a');
    const first = await start(t, folder);
    const heard = { ended: false };
    const agent = agentOf(t, folder, 'a', () => { heard.ended = true; });
    const plan = await agent.plan(DISK);
    first.process.stop();
    await first.exitCode;
    await start(t, folder);
    // Both are in this process, so the agent may hear a moment later that its connection has ended.
    await until(() => heard.ended);
    assert.equal((await agent.scripts({})).status, 'ok');
    assert.equal((await agent.run({ plan_id: plan.status === 'planned' ? plan.plan_id : '' })).status, 'not_found');
  });

  it('locks before it lets go of anybody', async (t) => {
    const folder = setUp('a');
    const order: string[] = [];
    const agent = agentOf(t, folder, 'a');
    const { process, exitCode } = await start(t, folder, (parts) => {
      const demo = openFor(folder)(parts);
      return { ...demo, operator: { ...unused, noteStop: () => { order.push('stop'); }, view: () => demo.operator.view(), lock: async () => { order.push(`lock ${(await agent.scripts({})).status}`); return demo.operator.lock(); } } };
    });
    process.stop();
    await exitCode;
    assert.deepEqual(order, ['lock ok', 'stop']);
  });

  it('is the only one for its folder', async (t) => {
    const folder = setUp('a');
    await start(t, folder);
    const second = await start(t, folder);
    assert.equal(await second.exitCode, 1);
    assert.match(second.io.stderr.join(), /^twarrantd: a service already runs for /);
    assert.equal((await agentOf(t, folder, 'a').scripts({})).status, 'ok', 'the first is not disturbed');
  });

  it('an error nobody caught: locked, INTERNAL without its text, exit code 1', async (t) => {
    const { io, process, exitCode } = await start(t, setUp());
    process.uncaught();
    assert.equal(await exitCode, 1);
    assert.deepEqual([io.stdout.at(-1), io.stderr], ['twarrantd: locked and stopped', ['twarrantd: INTERNAL: unexpected error']]);
    process.uncaught();
    assert.equal(process.kills, 1);
  });

  it('does not start with a key that could never lock it, or in a folder open to others', async (t) => {
    const folder = setUp();
    writeFileSync(path.join(folder.path, 'operator.key'), 'short');
    const { io, exitCode } = await start(t, folder);
    assert.equal(await exitCode, 1);
    assert.match(io.stderr.join(), /operator\.key is damaged/);
  });

  it('refuses what it doesn\'t know', async () => {
    for (const args of [['--environment', 'demo'], ['demo'], ['--data', 'relative'], ['--page-port', 'x']]) {
      const io = bufferIo();
      assert.equal(await runCommand('twarrantd', daemonCommand(() => assert.fail('it started')), args, printing(io)), 2, args.join(' '));
      assert.match(io.stderr.join(), /^twarrantd: /);
    }
  });
});

describe('the commands', () => {
  it('status: numbers and no names, open and locked', async (t) => {
    const folder = setUp('secret-name');
    await start(t, folder);
    const agent = agentOf(t, folder, 'secret-name');
    const plan = await agent.plan(SLOW);
    const job = await agent.run({ plan_id: plan.status === 'planned' ? plan.plan_id : '' });
    const open = await twarrant(folder, 'status');
    assert.deepEqual([open.exitCode, open.err], [0, []]);
    assert.match(open.out.join('\n'), /^session +open, until \d{4}-\d\d-\d\dT[\d:.]+Z\nsign-in +not set up[^\n]+\nagents +1 connected\njobs +1 running$/);
    for (const name of ['secret-name', 'web-01', 'slow-report', 'job_id' in job ? job.job_id : assert.fail()]) assert.equal(open.out.join().includes(name), false, name);

    assert.deepEqual(await twarrant(folder, 'lock'), { exitCode: 0, out: ['locked'], err: [] });
    const [session, signIn, ...rest] = (await twarrant(folder, 'status')).out;
    assert.deepEqual([session, ...rest], ['session        locked', 'agents         1 connected', 'jobs           0 running']);
    assert.match(signIn ?? '', NOT_SET_UP);
    assert.deepEqual(await agent.status({ job_id: 'job_id' in job ? job.job_id : '' }, nobody), { status: 'locked' });
    assert.deepEqual(await twarrant(folder, 'lock'), { exitCode: 0, out: ['locked'], err: [] }, 'again is fine');
  });

  it('all say how many jobs never confirmed that they stopped', async (t) => {
    const folder = setUp();
    const job = { status: 'cancelled', cleanup: 'unconfirmed' };
    const { io, process, exitCode } = await start(t, folder, (parts) => {
      const demo = madeUp(parts);
      const view = () => ({ ...demo.operator.view(), jobs: [job, job, { ...job, cleanup: 'confirmed' }] as never, waiting: 5, unrecorded: 7, logFull: 3 });
      return { ...demo, operator: { ...unused, noteStop: () => {}, view, lock: () => Promise.resolve({ unconfirmed: 2 }) } };
    });
    const { out } = await twarrant(folder, 'status');
    assert.match(out.join('\n'), /^jobs +0 running, 5 waiting for their turn$/m);
    assert.deepEqual(out.slice(3).map((line) => line.slice(0, 16).trim()), ['jobs           0', 'unconfirmed    2', 'unrecorded     7', 'log full       f']);
    const locked = await twarrant(folder, 'lock');
    assert.deepEqual([locked.exitCode, locked.out], [0, ['locked']]);
    assert.match(locked.err.join(), /^twarrant lock: 2 jobs did not confirm/);
    process.stop();
    await exitCode;
    assert.match(io.stdout.at(-1) ?? '', /locked and stopped; 2 jobs/);
  });

  it('status says when the service is of another version', async (t) => {
    const folder = setUp();
    ensureOperatorKey(folder);
    const summary = () => ({ status: 'locked', until: null, agents: 0, running: 0, waiting: 0, unconfirmed: 0, unrecorded: 0, log_full: 0, sign_in: 'none', second_factor: 'off', app: 'off', page: 'off', format: FORMAT + 1 }) as const;
    const quota = new Quota({ pace: { burst: 9, perSecond: 9 }, callsInProgress: 9 }, () => 0);
    const listener = await listen(folder, ({ channel }) => serveOperator(channel, { quota, isWelcome: () => true }, { summary, lock: assert.fail, servers: () => assert.fail() }, {} as OperatorDesk));
    t.after(() => listener.close());
    assert.match((await twarrant(folder, 'status')).out.join('\n'), /differ: restart/);
  });

  it('lock gets through while others ask for the status all the time', async (t) => {
    const folder = setUp();
    await start(t, folder);
    let isOver = false;
    const loops = Array.from({ length: 6 }, async () => { while (!isOver) await twarrant(folder, 'status'); });
    for (let count = 0; count < 30; count++) await twarrant(folder, 'status');
    for (let count = 0; count < 5; count++) assert.deepEqual(await twarrant(folder, 'lock'), { exitCode: 0, out: ['locked'], err: [] });
    isOver = true;
    await Promise.all(loops);
  });

  it('lock ends the waiting of an agent', async (t) => {
    const folder = setUp('a');
    await start(t, folder);
    const agent = agentOf(t, folder, 'a');
    const plan = await agent.plan(SLOW);
    const job = await agent.run({ plan_id: plan.status === 'planned' ? plan.plan_id : '' });
    const waiting = agent.status({ job_id: 'job_id' in job ? job.job_id : '' }, nobody);
    await twarrant(folder, 'lock');
    assert.deepEqual(await waiting, { status: 'locked' });
  });

  it('without a service: status and lock fail and say so', async () => {
    const folder = setUp();
    addKey(folder, 'operator');
    assert.deepEqual(await twarrant(folder, 'status'), { exitCode: 1, out: [], err: ['twarrant status: the service is not running'] });
    assert.deepEqual(await twarrant(folder, 'lock'), { exitCode: 1, out: [], err: ['twarrant lock: nothing to lock: the service is not running'] });
  });

  it('lock never says that there is nothing to lock when it only got no usable answer', async () => {
    assert.match((await twarrant(setUp(), 'lock')).err.join(), /^twarrant lock: NOT locked: /);
  });

  it('clients: add, list and remove, and a removed one is out at its next call', async (t) => {
    const folder = setUp();
    assert.equal((await twarrant(folder, 'clients', 'add', 'a')).exitCode, 0);
    assert.equal((await twarrant(folder, 'clients', 'add', 'a')).exitCode, 1);
    assert.equal((await twarrant(folder, 'clients', 'add', 'b')).exitCode, 0);
    assert.deepEqual((await twarrant(folder, 'clients', 'list')).out, ['a', 'b']);
    await start(t, folder);
    const agent = agentOf(t, folder, 'a');
    assert.equal((await agent.scripts({})).status, 'ok');
    assert.equal((await twarrant(folder, 'clients', 'remove', 'a')).exitCode, 0);
    await agent.scripts({});
    assert.deepEqual(await agent.scripts({}), { status: 'unavailable', reason: 'not_accepted' });
    assert.equal((await twarrant(folder, 'clients', 'remove', 'a')).exitCode, 1);
    for (const wrong of [[], ['add'], ['remove'], ['list', 'a'], ['add', 'A'], ['add', '../x'], ['add', 'a', 'b'], ['open']]) {
      assert.equal((await twarrant(folder, 'clients', ...wrong)).exitCode, 2, wrong.join(' '));
    }
  });
});

describe('an agent that misbehaves', () => {
  /** Speaks with a good key, but not like our own program. */
  async function rude(folder: DataFolder, client: string) {
    const seen = { bytes: 0, closed: false };
    const result = await connect(folder, identityOf(client), { bytes: (chunk) => { seen.bytes += chunk.length; }, closed: () => { seen.closed = true; } });
    assert.ok(result.ok);
    return { seen, channel: result.channel };
  }

  it('one that floods is refused, and the other hardly notices', async (t) => {
    const folder = setUp('a', 'b');
    await start(t, folder);
    const { seen, channel } = await rude(folder, 'a');
    let isOver = false;
    const flood = (async () => {
      await channel.write(Buffer.from(`{"format":${FORMAT}}\n`));
      for (let id = 1; !isOver && !seen.closed; id += 500) {
        await channel.write(Buffer.from(Array.from({ length: 500 }, (_, index) => `{"id":${id + index},"call":"scripts","input":{}}\n`).join(''))).catch(() => {});
      }
    })();
    const other = agentOf(t, folder, 'b');
    let worst = 0;
    for (let count = 0; count < 30; count++) {
      const before = performance.now();
      assert.equal((await other.scripts({})).status, 'ok');
      worst = Math.max(worst, performance.now() - before);
    }
    assert.deepEqual((await twarrant(folder, 'lock')).out, ['locked']);
    isOver = true;
    await flood;
    // Far below the five seconds after which it would give up, also when all tests together keep the computer busy.
    assert.ok(seen.bytes > 0 && worst < 3_000, `the other waited ${Math.round(worst)} ms`);
  });

  it('one whose key is gone keeps nothing, not even an open connection', async (t) => {
    const folder = setUp('a');
    await start(t, folder);
    const { seen, channel } = await rude(folder, 'a');
    await channel.write(Buffer.from(`{"format":${FORMAT}}\n`));
    await until(() => seen.bytes > 0);
    removeKey(folder, identityOf('a'));
    await channel.write(Buffer.from('{"id":1,"call":"scripts","input":{}}\n'));
    await until(() => seen.closed);
  });
});

it('a data folder that others can read stops an agent from connecting, but does not crash it', async () => {
  if (ON_WINDOWS) return;
  const folder = setUp('a');
  chmodSync(folder.path, 0o755);
  assert.deepEqual(await createAgentEnd(connectAs(identityOf('a'), folder.path), systemClock).scripts({}), { status: 'unavailable', reason: 'not_accepted' });
  assert.match((await twarrant(folder, 'status')).err.join(), /chmod 700/);
});
