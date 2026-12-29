/** The listener, asked over raw connections: a browser would never send most of this. */
import assert from 'node:assert/strict';
import net from 'node:net';
import { describe, it, type TestContext } from 'node:test';

import { NotUnderstood, openPage } from '../../../src/page/index.ts';

const LOCAL = ['127.0.0.1', '::1'] as const;

async function start(t: TestContext, call: (body: unknown) => Promise<object> = async () => ({ status: 'fine' })) {
  const asked: unknown[] = [];
  const page = await openPage({ port: 0, scripts: new Map([['/page.js', 'say();']]), calls: () => new Map([['/number', async (body: unknown) => { asked.push(body); return call(body); }]]) });
  if ('why' in page) assert.fail(page.why);
  t.after(() => page.close());
  const port = Number(new URL(page.address).port);
  /** All that came back until the end of the connection. */
  const send = (text: string | Uint8Array, host: string = LOCAL[0]) => new Promise<string>((resolve) => {
    let answer = '';
    const socket = net.connect(port, host, () => void socket.write(text));
    socket.on('data', (bytes) => { answer += bytes.toString(); }).on('error', () => {}).on('close', () => { resolve(answer); });
  });
  const host = `localhost:${port}`;
  const get = (path: string, headers: Record<string, string> = {}) => send(`GET ${path} HTTP/1.1\r\n${lines({ host, ...headers })}\r\n`);
  const post = (body: string, headers: Record<string, string | undefined> = {}, path = '/number', method = 'POST') =>
    send(`${method} ${path} HTTP/1.1\r\n${lines({ host, origin: `http://${host}`, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(body)), ...headers })}\r\n${body}`);
  return { page, port, host, send, get, post, asked };
}

const lines = (headers: Record<string, string | undefined>): string => Object.entries(headers).map(([name, value]) => (value === undefined ? '' : `${name}: ${value}\r\n`)).join('');
const statusOf = (answer: string): number => Number(/^HTTP\/1\.1 (\d{3})/.exec(answer)?.[1] ?? 0);
const NUMBER = '{"number":"47"}';

describe('the page', () => {
  it('is there at both addresses, with its script and its style', async (t) => {
    const { get, send, host } = await start(t);
    for (const [path, type, part] of [['/', 'text/html', '<form id="sign-in">'], ['/page.js', 'text/javascript', 'say();'], ['/page.css', 'text/css', 'color-scheme']] as const) {
      const answer = await get(path);
      assert.equal(statusOf(answer), 200, path);
      assert.ok(answer.toLowerCase().includes(`content-type: ${type}`) && answer.includes(part), path);
    }
    assert.equal(statusOf(await send(`GET / HTTP/1.1\r\nhost: ${host}\r\n\r\n`, LOCAL[1])), 200);
  });

  it('forbids every answer to be kept, framed, or read by another page', async (t) => {
    const { get, post } = await start(t);
    for (const answer of [await get('/'), await get('/none'), await post(NUMBER)]) {
      const said = answer.toLowerCase();
      for (const header of ['cache-control: no-store', "default-src 'none'", "frame-ancestors 'none'", "form-action 'none'", 'x-content-type-options: nosniff', 'referrer-policy: no-referrer', 'connection: close']) assert.ok(said.includes(header), header);
      for (const header of ['access-control', 'set-cookie', 'strict-transport']) assert.equal(said.includes(header), false, header);
    }
  });

  it('has nothing in it that a strict content policy would stop', async (t) => {
    const { get } = await start(t);
    const answer = await get('/');
    assert.doesNotMatch(answer, /<style|style="|<script(?![^>]*src=)|\son\w+=/);
  });

  it('leads from the bare address to the name, because a passkey needs it, and from nowhere else', async (t) => {
    const { get, port, host } = await start(t);
    for (const other of [`127.0.0.1:${port}`, `[::1]:${port}`]) assert.match(await get('/', { host: other }), new RegExp(`200 OK[^]*href="http://${host}/"`));
    assert.equal(statusOf(await get('/page.js', { host: `127.0.0.1:${port}` })), 404);
  });

  it('answers to no other name, path or way of asking', async (t) => {
    const { get, send, post, host, port } = await start(t);
    for (const other of ['example.test', `example.test:${port}`, 'localhost', `localhost:${port + 1}`, `localhost.example.test:${port}`, `LOCALHOST:${port}`, '']) assert.equal(statusOf(await get('/', { host: other })), 404, other);
    for (const path of ['/index.html', '/../package.json', '/page.js?x', '//', '/%2e%2e/', 'http://example.test/']) assert.equal(statusOf(await get(path)), 404, path);
    for (const method of ['HEAD', 'PUT', 'DELETE', 'OPTIONS', 'PATCH']) assert.equal(statusOf(await post(NUMBER, {}, '/number', method)), 404, method);
    assert.equal(statusOf(await send(`GET /number HTTP/1.1\r\nhost: ${host}\r\n\r\n`)), 404, 'a call is not a page');
    assert.equal(statusOf(await send('GET / HTTP/1.1\r\n\r\n')), 400, 'no host at all');
  });
});

describe('a call', () => {
  it('goes through from our own page', async (t) => {
    const { post, asked } = await start(t);
    const answer = await post(NUMBER);
    assert.deepEqual([statusOf(answer), answer.endsWith('{"status":"fine"}'), asked], [200, true, [{ number: '47' }]]);
  });

  it('from any other page is refused before it is read', async (t) => {
    const { post, port, asked } = await start(t);
    for (const headers of [
      { origin: 'http://example.test' }, { origin: undefined }, { origin: 'null' }, { origin: `http://localhost:${port + 1}` }, { origin: `https://localhost:${port}` }, { origin: `http://127.0.0.1:${port}` },
      { 'sec-fetch-site': 'cross-site' }, { 'sec-fetch-site': 'same-site' }, { 'sec-fetch-site': 'none' }, { 'sec-fetch-site': undefined },
      { 'content-type': 'text/plain' }, { 'content-type': undefined }, { 'content-type': 'application/x-www-form-urlencoded' }, { host: `127.0.0.1:${port}` }, { host: 'example.test' },
    ]) assert.equal(statusOf(await post(NUMBER, headers)), 404, JSON.stringify(headers));
    assert.deepEqual(asked, []);
  });

  it('that is too long, broken or ambiguous never arrives', async (t) => {
    const { post, asked, send, host } = await start(t);
    for (const body of ['', '{', '{"number":"47","number":"48"}', `{"number":"${'4'.repeat(8_192)}"}`, '[[[[[[1]]]]]]', '\u{feff}{}']) assert.equal(statusOf(await post(body)), 404, body.slice(0, 40));
    const invalid = Buffer.concat([Buffer.from(`POST /number HTTP/1.1\r\n${lines({ host, origin: `http://${host}`, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json', 'content-length': '4' })}\r\n`), Buffer.from([0x22, 0xff, 0xfe, 0x22])]);
    assert.notEqual(statusOf(await send(invalid)), 200);
    assert.deepEqual(asked, []);
  });

  const headOf = (host: string, length: number) => `POST /number HTTP/1.1\r\n${lines({ host, origin: `http://${host}`, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json', 'content-length': String(length) })}\r\n`;

  it('that promises too much is over as soon as it has sent too much', async (t) => {
    const { send, host, asked } = await start(t);
    const began = performance.now();
    assert.notEqual(statusOf(await send(headOf(host, 50_000_000) + ' '.repeat(100_000))), 200);
    assert.ok(performance.now() - began < 3_000);
    assert.deepEqual(asked, []);
  });

  it('arrives whole when a character comes in two parts', async (t) => {
    const { port, host, asked } = await start(t);
    const body = Buffer.from('{"number":"ü"}');
    const socket = net.connect(port, LOCAL[0]);
    socket.setNoDelay(true).write(headOf(host, body.length));
    socket.write(body.subarray(0, 12), () => void setTimeout(() => void socket.write(body.subarray(12)), 50));
    await new Promise((resolve) => void socket.on('data', () => {}).on('close', resolve));
    assert.deepEqual(asked, [{ number: 'ü' }]);
  });

  it('that fails says nothing about it', async (t) => {
    const { post } = await start(t, async () => { throw new Error('a secret'); });
    const answer = await post(NUMBER);
    assert.deepEqual([statusOf(answer), answer.includes('secret')], [500, false]);
    const { post: other } = await start(t, async () => { throw new NotUnderstood(); });
    assert.equal(statusOf(await other(NUMBER)), 404);
  });
});

describe('the port', () => {
  const taken = (t: TestContext, host: string, port = 0) => new Promise<number>((resolve) => {
    const server = net.createServer().listen({ host, port, exclusive: true }, () => { resolve((server.address() as net.AddressInfo).port); });
    t.after(() => { server.close(); });
  });

  it('is ours at both addresses, or there is no page', async (t) => {
    for (const host of LOCAL) {
      const port = await taken(t, host);
      assert.deepEqual(await openPage({ port, scripts: new Map(), calls: () => new Map() }), { why: 'EADDRINUSE' }, host);
      // The other address was given back.
      await taken(t, host === '::1' ? '127.0.0.1' : '::1', port);
    }
  });

  it('is nobody else\'s while the page is there, and free after that', async (t) => {
    const { page, port } = await start(t);
    for (const host of LOCAL) {
      const code = await new Promise((resolve) => void net.createServer().once('error', (error: NodeJS.ErrnoException) => { resolve(error.code); }).listen({ host, port, exclusive: true }));
      assert.equal(code, 'EADDRINUSE', host);
    }
    await page.close();
    for (const host of LOCAL) await taken(t, host, port);
  });
});

describe('whoever only holds a connection', () => {
  const hold = (t: TestContext, port: number, host: string, text = '') => {
    const socket = net.connect(port, host, () => void (text !== '' && socket.write(text)));
    t.after(() => { socket.destroy(); });
    return new Promise<number>((resolve) => { const began = performance.now(); socket.on('error', () => {}).on('data', () => {}).on('close', () => { resolve(performance.now() - began); }); });
  };

  it('is cut off after a few seconds: silent, in the middle of its headers, or of its body', async (t) => {
    const { port, host } = await start(t);
    const head = `POST /number HTTP/1.1\r\n${lines({ host, origin: `http://${host}`, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json', 'content-length': '100' })}\r\n{`;
    for (const took of await Promise.all(['', 'GET / HT', head].map((text) => hold(t, port, LOCAL[0], text)))) assert.ok(took > 4_000 && took < 9_000, String(took));
  });

  it('is one of at most sixteen, at both addresses together, and the end of the service cuts all', async (t) => {
    const { port, get, page } = await start(t);
    const held = Array.from({ length: 16 }, (_, at) => hold(t, port, LOCAL[at % 2] ?? LOCAL[0]));
    await new Promise((resolve) => setImmediate(resolve));
    assert.ok(await Promise.race([hold(t, port, LOCAL[0]), ...held]) < 2_000, 'the next one is turned away');
    assert.equal(statusOf(await get('/')), 0);
    const began = performance.now();
    await page.close();
    await Promise.all(held);
    assert.ok(performance.now() - began < 1_000);
  });
});
