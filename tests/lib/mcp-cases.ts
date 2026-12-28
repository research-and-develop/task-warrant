/** Runs the cases of contracts/v1/mcp.md against any MCP server for the demo environment. */
import assert from 'node:assert/strict';

import { assertMatches, isObject, type Json, type JsonObject, readFixture } from './matching.ts';
import type { Ask, Call } from './jobs-cases.ts';

/** One connection to a server, line by line. */
export interface Peer {
  send(line: string): void;
  /** The next message, in the order they were sent. */
  next(): Promise<JsonObject>;
  /** Closes the connection and returns what came that nobody asked for. */
  close(): Promise<JsonObject[]>;
}

interface McpCase {
  readonly name: string;
  readonly exchange: readonly { readonly send: Json; readonly receive: readonly JsonObject[] }[];
}

export const mcpCases = (): readonly McpCase[] => readFixture<{ readonly cases: readonly McpCase[] }>('mcp').cases;

export async function runMcpCase({ exchange }: McpCase, peer: Peer): Promise<void> {
  for (const { send, receive } of exchange) {
    // A text is a line as it is; anything else is a message.
    peer.send(typeof send === 'string' ? send : JSON.stringify(send));
    for (const expected of receive) assertMatches(await peer.next(), expected, `after ${JSON.stringify(send).slice(0, 200)}`);
  }
  assert.deepEqual(await peer.close(), [], 'nothing else was sent');
}

const TOOLS: Readonly<Record<Call, string>> = {
  operations: 'twarrant_operations_list',
  plan: 'twarrant_jobs_plan',
  run: 'twarrant_jobs_run',
  status: 'twarrant_jobs_status',
  cancel: 'twarrant_jobs_cancel',
};

export const MODERN_META = {
  'io.modelcontextprotocol/protocolVersion': '2026-07-28',
  'io.modelcontextprotocol/clientInfo': { name: 'test', version: '1' },
  'io.modelcontextprotocol/clientCapabilities': {},
};

export type Revision = 'modern' | '2025-11-25' | '2025-06-18';

/** The calls of the jobs contract, as tool calls in one revision. */
export async function askOver(peer: Peer, revision: Revision): Promise<Ask> {
  let id = 0;
  const request = async (method: string, params: JsonObject): Promise<JsonObject> => {
    id += 1;
    peer.send(JSON.stringify({ jsonrpc: '2.0', id, method, params: revision === 'modern' ? { ...params, _meta: MODERN_META } : params }));
    const message = await peer.next();
    assert.equal(message['id'], id);
    return isObject(message['result']) ? message['result'] : assert.fail(JSON.stringify(message));
  };
  if (revision !== 'modern') {
    const opened = await request('initialize', { protocolVersion: revision, capabilities: {}, clientInfo: { name: 'test', version: '1' } });
    assert.equal(opened['protocolVersion'], revision);
    peer.send('{"jsonrpc":"2.0","method":"notifications/initialized"}');
  }
  return async (call, input) => {
    const result = await request('tools/call', { name: TOOLS[call], arguments: input });
    const { structuredContent: answer, content } = result;
    assert.ok(isObject(answer));
    assert.deepEqual(content, [{ type: 'text', text: JSON.stringify(answer) }], 'the text says the same');
    assert.equal(result['isError'], answer['status'] === 'invalid' ? true : undefined);
    assert.equal(result['resultType'], revision === 'modern' ? 'complete' : undefined);
    return answer;
  };
}
