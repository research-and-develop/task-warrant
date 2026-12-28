/** What the message cases of contracts/v1/mcp.md can't show: calls in progress, limits, failures. */
import assert from 'node:assert/strict';
import { it } from 'node:test';

import { McpServer, type Tool, type ToolAnswer } from '../../../../src/mcp/protocol/index.ts';
import { LineReader } from '../../../../src/wire/index.ts';
import { settle } from '../../service/fakes.ts';

interface Sent {
  readonly id?: unknown;
  readonly result?: { readonly structuredContent?: unknown; readonly content?: readonly { readonly text: string }[]; readonly isError?: boolean };
  readonly error?: { readonly code: number };
}

/** One tool that answers when the test says so. */
function setUp({ burst = 50, perSecond = 10, callsInProgress = 32 } = {}) {
  const calls: { readonly signal: AbortSignal; readonly answer: (word: string) => void; readonly fail: () => void }[] = [];
  const sent: Sent[] = [];
  const unexpected: unknown[] = [];
  const clock = { now: 0 };
  const tool: Tool = {
    name: 'slow',
    title: 'Slow',
    description: 'answers when told to',
    inputSchema: { type: 'object' },
    annotations: {},
    call: (_, signal) => {
      const { promise, resolve, reject } = Promise.withResolvers<ToolAnswer>();
      calls.push({ signal, answer: (word) => { resolve({ answer: { word }, isError: false }); }, fail: () => { reject(new Error('password=hunter2')); } });
      return promise;
    },
  };
  const server = new McpServer({
    name: 'test',
    version: '1',
    instructions: '',
    tools: [tool],
    limits: { pace: { burst, perSecond }, callsInProgress },
    now: () => clock.now,
    send: (line) => sent.push(JSON.parse(line) as Sent),
    onUnexpected: (error) => unexpected.push(error),
  });
  const receive = (message: object) => { server.receive({ ok: true, text: JSON.stringify({ jsonrpc: '2.0', ...message }) }); };
  receive({ id: 'open', method: 'initialize', params: { protocolVersion: '2025-11-25' } });
  sent.length = 0;
  const call = (id: string | number) => { receive({ id, method: 'tools/call', params: { name: 'slow' } }); };
  const cancel = (requestId: string | number) => { receive({ method: 'notifications/cancelled', params: { requestId } }); };
  return { server, receive, call, cancel, calls, sent, unexpected, clock };
}

const words = (sent: readonly Sent[]) => sent.map(({ id, result }) => [id, result?.structuredContent]);

it('calls run side by side and answer in any order', async () => {
  const { call, calls, receive, sent } = setUp();
  call(1);
  call('1');
  receive({ id: 2, method: 'ping' });
  calls[1]?.answer('second');
  await settle();
  calls[0]?.answer('first');
  await settle();
  assert.deepEqual(words(sent), [[2, undefined], ['1', { word: 'second' }], [1, { word: 'first' }]]);
});

it('an id in progress is refused without naming it, whatever the message', async () => {
  const { call, calls, receive, sent } = setUp();
  call(1);
  call(1);
  receive({ id: 1, method: 'ping' });
  receive({ id: 1, method: 7 });
  assert.deepEqual(sent.map(({ id, error }) => [id, error?.code]), [[undefined, -32600], [undefined, -32600], [undefined, -32600]]);
  assert.equal(calls.length, 1);
  calls[0]?.answer('x');
  await settle();
  call(1);
  assert.equal(calls.length, 2, 'answered, so the id is free again');
});

for (const id of [0, 7, '', 'x']) {
  it(`a cancelled call gets no answer, and its id can be used again: ${JSON.stringify(id)}`, async () => {
    const { call, cancel, calls, sent } = setUp();
    call(id);
    cancel(id);
    assert.equal(calls[0]?.signal.aborted, true);
    call(id);
    calls[0]?.answer('late');
    await settle();
    assert.deepEqual(sent, []);
    calls[1]?.answer('second');
    await settle();
    assert.deepEqual(words(sent), [[id, { word: 'second' }]]);
  });
}

it('cancelling something else changes nothing', () => {
  const { call, cancel, calls } = setUp();
  call(1);
  cancel('1');
  cancel(2);
  assert.equal(calls[0]?.signal.aborted, false);
});

it('too many calls in progress: told so, nothing done, and a cancelled one makes room', () => {
  const { call, cancel, calls, sent } = setUp({ callsInProgress: 2 });
  for (const id of [1, 2, 3]) call(id);
  assert.equal(calls.length, 2);
  assert.deepEqual(sent.map(({ id, result }) => [id, result?.isError, result?.structuredContent]), [[3, true, undefined]]);
  assert.match(sent[0]?.result?.content?.[0]?.text ?? '', /^Too many calls\. Nothing was done\./);
  cancel(1);
  call(4);
  assert.equal(calls.length, 3);
});

it('the pace: a burst, then so many per second, never more than a burst saved up', async () => {
  const { call, calls, clock, receive } = setUp({ burst: 3, perSecond: 10 });
  let id = 0;
  const attempt = async (count: number): Promise<number> => {
    const before = calls.length;
    for (let i = 0; i < count; i++) call(++id);
    for (const { answer } of calls) answer('x');
    await settle();
    return calls.length - before;
  };
  assert.equal(await attempt(5), 3);
  clock.now += 99;
  assert.equal(await attempt(1), 0);
  clock.now += 1;
  assert.equal(await attempt(2), 1);
  clock.now += 3_600_000;
  for (let i = 0; i < 100; i++) receive({ id: `ping-${i}`, method: 'ping' });
  assert.equal(await attempt(5), 3, 'other requests cost nothing');
});

it('a tool that throws: no answer, no text, and the owner is told', async () => {
  const { call, calls, sent, unexpected } = setUp();
  call(1);
  calls[0]?.fail();
  await settle();
  assert.deepEqual({ sent, unexpected: unexpected.length }, { sent: [], unexpected: 1 });
});

it('it never throws at the caller, even when sending does', () => {
  const unexpected: unknown[] = [];
  const server = new McpServer({
    name: 'test', version: '1', instructions: '', tools: [], limits: { pace: { burst: 1, perSecond: 1 }, callsInProgress: 1 },
    now: () => 0, send: () => { throw new Error('broken'); }, onUnexpected: (error) => unexpected.push(error),
  });
  server.receive({ ok: true, text: '{}' });
  assert.equal(unexpected.length, 1);
});

it('closed: calls are told to stop, and nothing is sent or read any more', async () => {
  const { server, call, calls, receive, sent } = setUp();
  call(1);
  server.close();
  assert.equal(calls[0]?.signal.aborted, true);
  calls[0]?.answer('late');
  receive({ id: 2, method: 'ping' });
  await settle();
  assert.deepEqual(sent, []);
});

it('an answer never holds a character that some readers take for a line end', async () => {
  const lines: string[] = [];
  const server = new McpServer({
    name: 'line\u2028end\u2029', version: '1', instructions: 'a\nb', tools: [], limits: { pace: { burst: 1, perSecond: 1 }, callsInProgress: 1 },
    now: () => 0, send: (line) => lines.push(line), onUnexpected: () => assert.fail(),
  });
  const reader = new LineReader(1_000, (line) => { server.receive(line); });
  reader.push(Buffer.from('{"jsonrpc":"2.0","id":"\u2028","method":"initialize","params":{"protocolVersion":"x"}}\n'));
  assert.doesNotMatch(lines[0] ?? '', /[\n\r\u2028\u2029]/);
  assert.deepEqual((({ id, result }) => [id, result.serverInfo.name])(JSON.parse(lines[0] ?? '') as { id: string; result: { serverInfo: { name: string } } }), ['\u2028', 'line\u2028end\u2029']);
});
