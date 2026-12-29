/** The page on this computer: two addresses, one name, and nobody else can take either meanwhile. */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';

import { parseJson } from '../kit/json/index.ts';
import { type Calls, NotUnderstood } from './calls.ts';
import { HTML, movedHtml, STYLE } from './html.ts';
import { HEADERS, ruled } from './rules.ts';

type Socket = IncomingMessage['socket'];

export interface PageParts {
  /** 0 takes any free one. */
  readonly port: number;
  /** Asked once, when the address is certain. */
  calls(address: string): Calls;
  /** What the browser runs, by path: the compiled src/page/browser. */
  readonly scripts: ReadonlyMap<string, string>;
}

export interface Page {
  readonly address: string;
  /** Cuts everybody off. */
  close(): Promise<void>;
}

/** `localhost` is both. */
const ADDRESSES = ['127.0.0.1', '::1'];
/** One that this computer doesn't have can't be taken by anybody else either. */
const NOT_HERE: ReadonlySet<string> = new Set(['EADDRNOTAVAIL', 'EAFNOSUPPORT']);
const MAX_CONNECTIONS = 16;
const MAX_BYTES = 8 * 1024;
const REQUEST_MS = 5_000;
const LOOK_MS = 500;

/** Why there is no page, even when only one of the two addresses can't be had: `EADDRINUSE` when it is somebody else's. */
export async function openPage({ port, calls, scripts }: PageParts): Promise<Page | { readonly why: string }> {
  /** Until both addresses are ours, whoever comes gets nothing. */
  const site: Pick<Site, 'calls'> & { host: string; calls: Calls } = { host: '', calls: new Map() };
  const files: Files = new Map<string, readonly [string, string]>([
    ['/', ['text/html; charset=utf-8', HTML]],
    ['/page.css', ['text/css; charset=utf-8', STYLE]],
    ...[...scripts].map(([path, text]) => [path, ['text/javascript; charset=utf-8', text]] as const),
  ]);
  const sockets = new Set<Socket>();
  const servers: Server[] = [];
  let chosen = port;
  for (const address of ADDRESSES) {
    const server = serverOf((request, response) => void answer(request, response, { ...site, files }), sockets);
    const taken = await listen(server, address, chosen);
    if (typeof taken === 'number') {
      servers.push(server);
      chosen = taken;
    } else if (!NOT_HERE.has(taken)) {
      await closeAll(servers, sockets);
      return { why: taken };
    }
  }
  if (servers.length === 0) return { why: 'EADDRNOTAVAIL' };
  site.host = `localhost:${chosen}`;
  const address = `http://${site.host}`;
  site.calls = calls(address);
  return { address, close: () => closeAll(servers, sockets) };
}

function serverOf(answered: (request: IncomingMessage, response: ServerResponse) => void, sockets: Set<Socket>): Server {
  // Without the last one Node looks only every 30 seconds.
  const limits = { headersTimeout: REQUEST_MS, requestTimeout: REQUEST_MS, connectionsCheckingInterval: LOOK_MS, maxHeaderSize: MAX_BYTES };
  const server = createServer(limits, answered);
  server.on('connection', (socket) => {
    if (sockets.size >= MAX_CONNECTIONS) {
      socket.destroy();
      return;
    }
    sockets.add(socket);
    socket.once('close', () => void sockets.delete(socket));
  });
  // Half a request, or none: no answer that would explain it.
  server.on('clientError', (_, socket) => void socket.destroy());
  return server;
}

/** The port, or why not. */
const listen = (server: Server, host: string, port: number): Promise<number | string> =>
  new Promise((resolve) => {
    server.once('error', (error) => {
      resolve('code' in error ? String(error.code) : 'unknown');
    });
    server.listen({ host, port, exclusive: true }, () => {
      server.on('error', () => {});
      const address = server.address();
      resolve(typeof address === 'object' && address !== null ? address.port : 'unknown');
    });
  });

async function closeAll(servers: readonly Server[], sockets: ReadonlySet<Socket>): Promise<void> {
  const closed = servers.map((server) => new Promise((done) => void server.close(done)));
  for (const socket of sockets) socket.destroy();
  await Promise.all(closed);
}

type Files = ReadonlyMap<string, readonly [type: string, text: string]>;

interface Site {
  readonly host: string;
  readonly files: Files;
  readonly calls: Calls;
}

async function answer(request: IncomingMessage, response: ServerResponse, { host, files, calls }: Site): Promise<void> {
  const send = (status: number, type: string, text: string) => {
    // One connection for each request, so that nobody holds one of the few for nothing.
    response.writeHead(status, { ...HEADERS, 'content-type': type, 'content-length': Buffer.byteLength(text), connection: 'close' }).end(text);
  };
  const nothing = () => {
    send(404, 'text/plain; charset=utf-8', 'Not found\n');
  };
  response.on('error', () => {});
  const { method = '', url: path = '', headers } = request;
  const rule = ruled({ method, path, headers }, host).status;
  const file = rule === 'page' ? files.get(path) : undefined;
  const call = rule === 'call' ? calls.get(path) : undefined;
  if (rule === 'elsewhere') send(200, 'text/html; charset=utf-8', movedHtml(`http://${host}/`));
  else if (file !== undefined) send(200, ...file);
  else if (call === undefined) nothing();
  else {
    try {
      const text = await bodyOf(request);
      const json = text === null ? null : parseJson(text, { maxLength: MAX_BYTES, maxDepth: 4 });
      if (json?.ok !== true) nothing();
      else send(200, 'application/json', JSON.stringify(await call(json.value)));
    } catch (error) {
      // What happened stays here. A bug of ours ends this request and nothing else.
      if (error instanceof NotUnderstood) nothing();
      else send(500, 'text/plain; charset=utf-8', 'Error\n');
    }
  }
}

/** Null when it is too long, or not UTF-8. */
async function bodyOf(request: IncomingMessage): Promise<string | null> {
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  let [text, length] = ['', 0];
  for await (const chunk of request) {
    if (!(chunk instanceof Uint8Array)) return null;
    length += chunk.length;
    if (length > MAX_BYTES) return null;
    text += decoder.decode(chunk, { stream: true });
  }
  return text + decoder.decode();
}
