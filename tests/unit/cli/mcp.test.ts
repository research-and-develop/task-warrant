/** `twarrant mcp` with a stand-in for the process: the cases of the contract, and what no client can cause. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { systemClock } from '../../../src/cli/clock.ts';
import { waitingSide } from '../../../src/core/jobs/waiting.ts';
import { openDemo, DEMO_CLIENT } from '../../../src/demo/index.ts';
import type { Environment } from '../../../src/environment/index.ts';
import { main } from '../../../src/cli/main.ts';
import { serveMcp } from '../../../src/cli/serve-mcp.ts';
import type { Stdio } from '../../../src/cli/stdio.ts';
import type { JsonObject } from '../../lib/matching.ts';
import { mcpCases, type Peer, runMcpCase } from '../../lib/mcp-cases.ts';
import { settle } from '../service/fakes.ts';
import { bufferIo, printing } from './buffer-io.ts';

const agentOf = (demo: Environment) => waitingSide(demo.forClient(DEMO_CLIENT), systemClock);

/** The process as the command sees it. */
function standIn(write?: Stdio['write']) {
  const received: JsonObject[] = [];
  const process = { bytes: (_: Uint8Array) => {}, end: () => {}, uncaught: () => {}, kills: 0, reading: true };
  const stdio: Stdio = {
    read(onBytes, onEnd) {
      Object.assign(process, { bytes: onBytes, end: onEnd });
    },
    stopReading: () => { process.reading = false; },
    write: write ?? ((bytes) => {
      for (const line of Buffer.from(bytes).toString().trimEnd().split('\n')) received.push(JSON.parse(line) as JsonObject);
      return Promise.resolve();
    }),
    onUncaught: (run) => { process.uncaught = run; },
    kill: () => { process.kills += 1; },
  };
  return { stdio, process, received };
}

function start(write?: Stdio['write']) {
  const io = bufferIo();
  const { stdio, process, received } = standIn(write);
  const exitCode = main(['mcp', '--environment', 'demo'], { ...printing(io), stdio });
  const send = (line: string) => { process.bytes(Buffer.from(`${line}\n`)); };
  const peer: Peer = {
    send,
    async next() {
      for (let turn = 0; received.length === 0 && turn < 100; turn++) await settle();
      return received.shift() ?? assert.fail('no answer');
    },
    async close() {
      process.end();
      assert.equal(await exitCode, 0);
      return received;
    },
  };
  return { io, process, exitCode, peer };
}

describe('mcp contract v1, in-process', () => {
  for (const mcpCase of mcpCases()) it(mcpCase.name, () => runMcpCase(mcpCase, start().peer));
});

const timers = () => globalThis.process.getActiveResourcesInfo().filter((name) => name === 'Timeout').length;

it('the end of input ends it: no more reading, exit code 0, nothing said, no timer left', async () => {
  const before = timers();
  const { io, process, exitCode } = start();
  process.end();
  assert.equal(await exitCode, 0);
  assert.equal(timers(), before);
  assert.deepEqual({ reading: process.reading, kills: process.kills, out: io.stdout, err: io.stderr }, { reading: false, kills: 0, out: [], err: [] });
});

it('a client that is gone when we answer ends it the same way', async () => {
  const { exitCode, peer, process } = start(() => Promise.reject(new Error('EPIPE')));
  peer.send('{"jsonrpc":"2.0","id":1,"method":"ping"}');
  assert.equal(await exitCode, 0);
  assert.equal(process.kills, 0);
});

it('an error nobody caught: INTERNAL without its text, exit code 1', async () => {
  const { io, process, exitCode } = start();
  process.uncaught();
  assert.equal(await exitCode, 1);
  assert.deepEqual(io.stderr, ['twarrant mcp: INTERNAL: unexpected error']);
  assert.equal(process.kills, 0);
  process.uncaught();
  assert.equal(process.kills, 1, 'a second one ends it on the spot');
});

it('a client that goes away: the session is locked, once', async () => {
  const { stdio, process } = standIn();
  let locked = 0;
  const why = serveMcp({ instructions: '', agent: agentOf(openDemo()), leave: () => { locked += 1; return Promise.resolve(); } }, stdio);
  process.end();
  assert.equal(await why, 'client-gone');
  assert.equal(locked, 1);
});

it('a service that throws: no answer, the session is locked, and the caller is told', async () => {
  const { stdio, process, received } = standIn();
  const broken = () => { throw new Error('password=hunter2'); };
  let locked = 0;
  const client = { scripts: broken, plan: broken, run: broken, status: broken, cancel: broken };
  const why = serveMcp({ instructions: '', agent: waitingSide(client, systemClock), leave: () => { locked += 1; return Promise.resolve(); } }, stdio);
  process.bytes(Buffer.from('{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25"}}\n'));
  process.bytes(Buffer.from('{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"twarrant_scripts_list"}}\n'));
  assert.equal(await why, 'unexpected');
  assert.deepEqual({ locked, answers: received.map(({ id }) => id) }, { locked: 1, answers: [1] });
});

it('an error nobody caught while it ends is reported all the same', async () => {
  const { stdio, process } = standIn();
  const why = serveMcp({ instructions: '', agent: agentOf(openDemo()), leave: () => { process.uncaught(); return Promise.resolve(); } }, stdio);
  process.end();
  assert.equal(await why, 'unexpected');
});

describe('the limits of the program', () => {
  /** A connection whose time stands still, so no call is given back. */
  async function connection() {
    const { stdio, process, received } = standIn();
    const demo = openDemo();
    const client = demo.forClient(DEMO_CLIENT);
    const standing = { now: () => 0, after: () => () => {} };
    const why = serveMcp({ instructions: '', agent: waitingSide(client, standing), leave: () => demo.operator.lock() }, stdio, standing);
    let id = 0;
    const call = async (name: string, args: object): Promise<string> => {
      id += 1;
      process.bytes(Buffer.from(`${JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name: `twarrant_${name}`, arguments: args } })}\n`));
      await settle();
      return JSON.stringify(received.find((message) => message['id'] === id) ?? 'waiting');
    };
    process.bytes(Buffer.from('{"jsonrpc":"2.0","id":"open","method":"initialize","params":{"protocolVersion":"2025-11-25"}}\n'));
    return { client, call, close: () => { process.end(); return why; } };
  }

  it('50 calls, one after the other, and not one more', async () => {
    const { call, close } = await connection();
    for (let count = 0; count < 50; count++) assert.doesNotMatch(await call('scripts_list', {}), /Too many calls/);
    assert.match(await call('scripts_list', {}), /Too many calls/);
    await close();
  });

  it('32 calls that wait, and not one more', async () => {
    const { client, call, close } = await connection();
    const plan = client.plan({ script: 'slow-report', target: 'web-01', arguments: {} });
    const job = client.run({ plan_id: plan.status === 'planned' ? plan.plan_id : '' });
    const args = { job_id: 'job_id' in job ? job.job_id : '' };
    for (let count = 0; count < 32; count++) assert.equal(await call('jobs_status', args), '"waiting"');
    assert.match(await call('jobs_status', args), /Too many calls/);
    assert.equal(await close(), 'client-gone');
  });
});

it('a write that is stuck: killed after the grace period', async () => {
  const { exitCode, peer, process } = start(() => new Promise(() => {}));
  peer.send('{"jsonrpc":"2.0","id":1,"method":"ping"}');
  process.end();
  await exitCode;
  assert.equal(process.kills, 1);
});

const WRONG = [
  [], ['--environment', 'prod'], ['--environment', ''], ['--client', ''], ['--client', 'A'], ['--client', '../operator'], ['--data', '/x'],
  ['--client', 'a', '--environment', 'demo'], ['--environment', 'demo', '--data', '/x'], ['--client', 'a', '--data', 'relative'], ['--client', 'a', '--data', ''], ['a'],
];
for (const args of WRONG) {
  it(`nothing is guessed: ${JSON.stringify(args)}`, async () => {
    const io = bufferIo();
    assert.equal(await main(['mcp', ...args], printing(io)), 2);
    assert.equal(io.stderr.length, 1);
    assert.match(io.stderr[0] ?? '', /^twarrant mcp: /);
  });
}
