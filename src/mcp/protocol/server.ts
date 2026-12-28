import type { UnknownRecord } from '../../kit/schema/index.ts';
import type { Line } from './lines.ts';
import { asRecord, ERROR, errorLine, type Message, readId, readMessage, type RequestId, resultLine, type RpcError } from './messages.ts';
import { Pace, type PaceLimit } from './pace.ts';
import { agreedVersion, MISSING_VERSION, MODERN_VERSIONS, type Revision, revisionOf } from './revision.ts';
import { TOO_MANY_CALLS, type Tool, toolResult } from './tool.ts';

export interface McpServerParts {
  readonly name: string;
  readonly version: string;
  /** For the agent: what this server is for and how its tools work together. */
  readonly instructions: string;
  readonly tools: readonly Tool[];
  readonly limits: { readonly pace: PaceLimit; readonly callsInProgress: number };
  /** Milliseconds that never go back. */
  readonly now: () => number;
  /** Takes one line, without its end. Must not wait. */
  readonly send: (line: string) => void;
  /** A tool threw, or we have a bug. No answer is sent; the owner should end the connection. */
  readonly onUnexpected: (error: unknown) => void;
}

type Request = Extract<Message, { readonly kind: 'request' }>;
type Reply = { readonly result: object } | { readonly error: RpcError };

const refuse = (code: RpcError['code'], message: string): Reply => ({ error: { code, message } });

/** An MCP server for tools, for one client. It holds no authority: a tool brings its own. */
export class McpServer {
  readonly #parts: McpServerParts;
  readonly #tools: ReadonlyMap<string, Tool>;
  readonly #pace: Pace;
  readonly #calls = new Map<RequestId, AbortController>();
  #handshakeDone = false;
  #closed = false;

  constructor(parts: McpServerParts) {
    this.#parts = parts;
    this.#tools = new Map(parts.tools.map((tool) => [tool.name, tool]));
    this.#pace = new Pace(parts.limits.pace, parts.now);
  }

  /** Never throws and never waits: answers go to `send` when they are ready, in any order. */
  receive(line: Line): void {
    if (this.#closed) return;
    try {
      this.#handle(readMessage(line));
    } catch (error) {
      this.#parts.onUnexpected(error);
    }
  }

  /** The client is gone: calls in progress are told so, and nothing more is sent. */
  close(): void {
    this.#closed = true;
    for (const call of this.#calls.values()) call.abort();
    this.#calls.clear();
  }

  #handle(message: Message): void {
    switch (message.kind) {
      case 'request':
        this.#request(message);
        return;
      case 'notification':
        if (message.method === 'notifications/cancelled') this.#cancel(readId(message.params['requestId']));
        return;
      case 'bad':
        this.#parts.send(errorLine(this.#isTaken(message.id) ? null : message.id, message.error));
        return;
      case 'response':
        return;
    }
  }

  #request(request: Request): void {
    const { id, method, params } = request;
    if (this.#isTaken(id)) {
      this.#parts.send(errorLine(null, { code: ERROR.invalidRequest, message: 'the id belongs to a request in progress' }));
      return;
    }
    const revision = revisionOf(params, this.#handshakeDone);
    if (typeof revision !== 'string') this.#reply(id, 'modern', { error: revision });
    else if (method === 'tools/call' && revision !== 'before-handshake') this.#call(request, revision);
    else this.#reply(id, revision, this.#answer(method, params, revision));
  }

  /** Every method but `tools/call`: answered at once. */
  #answer(method: string, params: UnknownRecord, revision: Revision): Reply {
    const { name, version, instructions } = this.#parts;
    const capabilities = { tools: {} };
    if (method === 'server/discover' && revision === 'modern') {
      return { result: { supportedVersions: MODERN_VERSIONS, capabilities, instructions, ...NOT_CACHED } };
    }
    if (method === 'initialize' && revision !== 'modern') {
      const asked = params['protocolVersion'];
      if (typeof asked !== 'string') return refuse(ERROR.invalidParams, '"protocolVersion" is a text');
      this.#handshakeDone = true;
      return { result: { protocolVersion: agreedVersion(asked), capabilities, serverInfo: { name, version }, instructions } };
    }
    if (method === 'ping' && revision !== 'modern') return { result: {} };
    if (revision === 'before-handshake') return { error: MISSING_VERSION };
    if (method === 'tools/list') {
      // We never hand out a cursor, so none can be right.
      if (params['cursor'] !== undefined) return refuse(ERROR.invalidParams, 'unknown "cursor"');
      const tools = [...this.#tools.values()].map(({ name, title, description, inputSchema, annotations }) => ({ name, title, description, inputSchema, annotations }));
      return { result: { tools, ...(revision === 'modern' ? NOT_CACHED : {}) } };
    }
    return refuse(ERROR.methodNotFound, 'Method not found');
  }

  #call({ id, params }: Request, revision: Revision): void {
    const name = params['name'];
    const tool = typeof name === 'string' ? this.#tools.get(name) : undefined;
    const args = params['arguments'] === undefined ? {} : asRecord(params['arguments']);
    if (tool === undefined) this.#reply(id, revision, refuse(ERROR.invalidParams, 'Unknown tool'));
    else if (args === null) this.#reply(id, revision, refuse(ERROR.invalidParams, '"arguments" is an object'));
    else if (this.#calls.size >= this.#parts.limits.callsInProgress || !this.#pace.take()) this.#reply(id, revision, { result: TOO_MANY_CALLS });
    else this.#run(id, revision, tool, args).catch(this.#parts.onUnexpected);
  }

  async #run(id: RequestId, revision: Revision, tool: Tool, args: UnknownRecord): Promise<void> {
    const call = new AbortController();
    this.#calls.set(id, call);
    const answer = await tool.call(args, call.signal);
    // Cancelled meanwhile: the id is free again and may already belong to another call.
    if (call.signal.aborted) return;
    this.#calls.delete(id);
    this.#reply(id, revision, { result: toolResult(answer) });
  }

  #cancel(id: RequestId | null): void {
    if (id === null) return;
    this.#calls.get(id)?.abort();
    this.#calls.delete(id);
  }

  #isTaken(id: RequestId | null): boolean {
    return id !== null && this.#calls.has(id);
  }

  #reply(id: RequestId, revision: Revision, reply: Reply): void {
    if ('error' in reply) this.#parts.send(errorLine(id, reply.error));
    else this.#parts.send(resultLine(id, revision === 'modern' ? this.#modern(reply.result) : reply.result));
  }

  #modern(result: object): object {
    const { name, version } = this.#parts;
    return { resultType: 'complete', ...result, _meta: { 'io.modelcontextprotocol/serverInfo': { name, version } } };
  }
}

/** Asked again each time: an answer costs nothing here, and a stale one could mislead. */
const NOT_CACHED = { ttlMs: 0, cacheScope: 'private' } as const;
