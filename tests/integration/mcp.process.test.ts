/** `twarrant mcp` as a process: how it ends, what it says besides messages, and clients that misbehave. */
import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, it } from 'node:test';

import { askOver } from '../lib/mcp-cases.ts';
import { COMPILED_CLI, ROOT } from './lib/executable.ts';
import { startMcp } from './lib/mcp-process.ts';

const OPEN = '{"jsonrpc":"2.0","id":"open","method":"initialize","params":{"protocolVersion":"2025-11-25"}}';
const LIST = '{"jsonrpc":"2.0","id":"list","method":"tools/list"}';
const CLEAN = { code: 0, signal: null, stderr: '' };

/** A plan and a job that runs until it is stopped. */
async function withRunningJob() {
  const peer = startMcp();
  const ask = await askOver(peer, '2025-11-25');
  const plan = await ask('plan', { script: 'slow-report', target: 'web-01', arguments: {} });
  const job = await ask('run', { plan_id: plan['plan_id'] ?? null });
  assert.equal(job['status'], 'running');
  return { peer, id: job['job_id'] ?? null };
}

describe('twarrant mcp as a process', { concurrency: 4 }, () => {
  it('ends when its input ends, although a job runs and a call waits for it', async () => {
    const { peer, id } = await withRunningJob();
    peer.send(JSON.stringify({ jsonrpc: '2.0', id: 'wait', method: 'tools/call', params: { name: 'twarrant_jobs_status', arguments: { job_id: id } } }));
    peer.send('{"jsonrpc":"2.0","id":"ping","method":"ping"}');
    assert.equal((await peer.next())['id'], 'ping', 'the waiting call holds nothing up');
    const start = performance.now();
    assert.deepEqual(await peer.close(), []);
    assert.ok(performance.now() - start < 5_000, 'it did not sit out its 45 seconds');
  });

  it('ends when nobody reads its output any more, although its input stays open', async () => {
    const { peer } = await withRunningJob();
    peer.child.stdout?.destroy();
    peer.send(LIST);
    peer.send(LIST);
    assert.deepEqual(await peer.ended, CLEAN);
  });

  it('ends when its input ends, although a write is stuck because the client does not read', async () => {
    const peer = startMcp({ read: false });
    peer.send(OPEN);
    for (let i = 0; i < 500; i++) peer.send(LIST);
    peer.child.stdin?.end();
    const { stderr } = await peer.ended;
    assert.equal(stderr, '');
  });

  it('ends by itself when a client keeps asking and never reads', async () => {
    const peer = startMcp({ read: false });
    peer.send(OPEN);
    for (let i = 0; i < 5_000; i++) peer.send(LIST);
    const { stderr } = await peer.ended;
    assert.equal(stderr, '');
  });

  it('a message over 256 KiB is refused, and the next one is answered', async () => {
    const peer = startMcp();
    const ping = (length: number) => {
      const empty = '{"jsonrpc":"2.0","id":1,"method":"ping","x":""}';
      peer.send(empty.replace('""', `"${'x'.repeat(length - empty.length)}"`));
    };
    ping(256 * 1024);
    assert.deepEqual(await peer.next(), { jsonrpc: '2.0', id: 1, result: {} });
    ping(256 * 1024 + 1);
    assert.equal(((await peer.next())['error'] as { code: number }).code, -32600);
    peer.send('{"jsonrpc":"2.0","id":2,"method":"ping"}');
    assert.deepEqual(await peer.next(), { jsonrpc: '2.0', id: 2, result: {} });
    assert.deepEqual(await peer.close(), []);
  });

  it('a flood of calls: the first are answered, the rest is told to slow down', async () => {
    const peer = startMcp();
    peer.send(OPEN);
    await peer.next();
    for (let id = 0; id < 200; id++) peer.send(JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name: 'twarrant_scripts_list' } }));
    let refused = 0;
    for (let i = 0; i < 200; i++) if ((JSON.stringify(await peer.next())).includes('Too many calls')) refused += 1;
    // How many get through depends on how the pipe cuts them up: 32 at least, and never many more than 50.
    assert.ok(refused > 100 && refused <= 168, `${refused} refused`);
    assert.deepEqual(await peer.close(), []);
  });

  it('nothing from its environment appears anywhere', async () => {
    const secret = 'synthetic-secret-in-the-environment';
    const peer = startMcp({ env: { TWARRANT_TOKEN: secret, CLAUDE_CODE_MESSAGING_TOKEN: secret } });
    const ask = await askOver(peer, '2025-11-25');
    await ask('scripts', {});
    await ask('scripts', { [secret]: 1 });
    peer.send('{"jsonrpc":');
    await peer.next();
    await peer.close();
    // The agent is told what to type for the guide. Whoever started us knows that path.
    const said = peer.stdout().replace(/"instructions":"(?:[^"\\]|\\.)*"/, '') + (await peer.ended).stderr;
    assert.match(peer.stdout(), /"instructions":"[^\n]*index\.js\S* help scripts/);
    assert.doesNotMatch(said, new RegExp(secret));
    assert.ok(!said.includes(ROOT) && !said.includes(JSON.stringify(ROOT).slice(1, -1)), 'nor does a path anywhere else');
  });

  it('an error nobody caught: one line, without its text, and exit code 1', async () => {
    // Throws from outside our code as soon as we listen for such errors.
    const fault = `process.on('newListener', (name) => { if (name === 'uncaughtException') setImmediate(() => { throw new Error('password=hunter2'); }); });`;
    const { ended } = startMcp({ command: [process.execPath, '--import', `data:text/javascript,${encodeURIComponent(fault)}`, COMPILED_CLI] });
    assert.deepEqual(await ended, { code: 1, signal: null, stderr: 'twarrant mcp: INTERNAL: unexpected error\n' });
  });

  it('works with no right but to read its own files: no network, no writing, no child process', async () => {
    const rights = ['--permission', `--allow-fs-read=${path.join(ROOT, 'dist')}`, `--allow-fs-read=${path.join(ROOT, 'package.json')}`];
    const peer = startMcp({ command: [process.execPath, ...rights, COMPILED_CLI] });
    const ask = await askOver(peer, 'modern');
    const plan = await ask('plan', { script: 'disk-report', target: 'web-01', arguments: { limit: 80 } });
    const job = await ask('run', { plan_id: plan['plan_id'] ?? null });
    assert.equal((await ask('status', { job_id: job['job_id'] ?? null }))['status'], 'succeeded');
    assert.deepEqual(await peer.close(), []);
  });
});
