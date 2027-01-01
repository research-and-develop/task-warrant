/** Both ends of the pipe, over a real one: who gets in, who doesn't, and what a flood can't do. */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { connect as connectSecurely, TLSSocket } from 'node:tls';

import { addressOf } from '../../../src/local/address.ts';
import { addKey, type DataFolder, identityOf, listen, LocalProblem, OPERATOR, removeKey } from '../../../src/local/index.ts';
import { readKey } from '../../../src/local/keys.ts';
import { UNPROVEN } from '../../../src/local/listen.ts';
import { SUITE } from '../../../src/local/secure.ts';
import { selfSigned } from './certificate.ts';
import { call, echo, ON_WINDOWS, temporaryFolder, until } from './support.ts';

const [a, b] = [identityOf('a'), identityOf('b')];

function setUp(): DataFolder {
  const folder = temporaryFolder();
  for (const identity of [a, b, OPERATOR]) addKey(folder, identity);
  return folder;
}

/** A client of our own making, to send what ours never would. */
function strange(folder: DataFolder, { key, identity = a, session, suite = {}, quiet = false }: { quiet?: boolean; key?: Uint8Array; identity?: string; session?: Buffer; suite?: object }) {
  const seen = { secure: false, text: '', closed: false, error: '', sessions: [] as Buffer[] };
  const raw = net.connect(addressOf(folder));
  raw.on('error', () => {});
  const socket = connectSecurely({
    ...SUITE,
    ...suite,
    socket: raw,
    checkServerIdentity: () => undefined,
    rejectUnauthorized: false,
    ...(key === undefined ? {} : { pskCallback: () => ({ psk: key, identity }) }),
    ...(session === undefined ? {} : { session }),
  });
  socket.on('secureConnect', () => { seen.secure = true; if (!quiet) socket.write('hello'); });
  socket.on('session', (kept: Buffer) => { seen.sessions.push(kept); });
  socket.on('data', (chunk: Buffer) => { seen.text += chunk.toString(); });
  socket.on('error', (error: NodeJS.ErrnoException) => { seen.error = error.code ?? 'error'; });
  socket.on('close', () => { seen.closed = true; });
  return { seen, socket };
}

describe('who gets in', () => {
  it('everybody under the name of their key', async (t) => {
    const folder = setUp();
    const { visitors } = await echo(t, folder);
    for (const identity of [a, b, OPERATOR]) assert.equal(await (await call(folder, identity)).ask('hi'), `${identity}:hi`);
    assert.deepEqual(visitors.map((visitor) => [visitor.identity, visitor.isCurrent()]), [[a, true], [b, true], [OPERATOR, true]]);
  });

  it('nobody without a key, with a wrong one or an unknown name; and the last two look the same', async (t) => {
    const folder = setUp();
    const { visitors } = await echo(t, folder);
    assert.deepEqual((await call(folder, identityOf('c'))).result, { ok: false, reason: 'not_accepted' });
    assert.deepEqual((await call(null)).result, { ok: false, reason: 'not_accepted' });
    const outcomes = [];
    for (const [identity, key] of [[a, randomBytes(32)], ['client-nobody', randomBytes(32)], ['client-nobody', new Uint8Array(32)], ['../operator', randomBytes(32)], [b, readKey(folder, a)]] as const) {
      const { seen } = strange(folder, { identity, key: key ?? assert.fail() });
      await until(() => seen.closed);
      outcomes.push({ secure: seen.secure, error: seen.error, text: seen.text });
    }
    const refused = { secure: false, error: 'ERR_SSL_TLSV1_ALERT_DECRYPT_ERROR', text: '' };
    assert.deepEqual(outcomes, [refused, refused, refused, refused, refused]);
    assert.equal(visitors.length, 0);
  });

  it('nobody with a session kept from before, whether the key is still there or not', async (t) => {
    const folder = setUp();
    const { visitors } = await echo(t, folder);
    const first = strange(folder, { key: readKey(folder, a) ?? assert.fail() });
    await until(() => first.seen.text === `${a}:hello` && first.seen.sessions.length > 0);
    const [session] = first.seen.sessions;
    first.socket.destroy();
    for (const isThere of [true, false]) {
      if (!isThere) removeKey(folder, a);
      const { seen } = strange(folder, { session: session ?? assert.fail() });
      await until(() => seen.closed);
      assert.equal(seen.text, '');
    }
    assert.equal(visitors.length, 1);
  });

  it('nobody with another suite, an older TLS or no TLS at all', async (t) => {
    const folder = setUp();
    const { visitors } = await echo(t, folder);
    const key = readKey(folder, a) ?? assert.fail();
    for (const suite of [{ ciphers: 'TLS_AES_128_GCM_SHA256' }, { minVersion: 'TLSv1.2', maxVersion: 'TLSv1.2', ciphers: 'PSK-CHACHA20-POLY1305' }, { ecdhCurve: 'X25519' }]) {
      const { seen } = strange(folder, { key, suite });
      await until(() => seen.closed);
      assert.equal(seen.secure, false, JSON.stringify(suite));
    }
    const plain = net.connect(addressOf(folder)).on('error', () => {}).resume();
    plain.write('{"id":1,"call":"lock","input":{}}\n');
    await until(() => plain.destroyed);
    assert.equal(visitors.length, 0);
  });

  it('a removed key counts no more, also on a connection that is open; nor does its successor', async (t) => {
    const folder = setUp();
    const { visitors } = await echo(t, folder);
    await (await call(folder)).ask('hi');
    removeKey(folder, a);
    assert.equal(visitors[0]?.isCurrent(), false);
    addKey(folder, a);
    assert.equal(visitors[0]?.isCurrent(), false);
    assert.equal(await (await call(folder)).ask('again'), `${a}:again`);
  });
});

describe('a false service', () => {
  /** Whatever comes in decrypted is what the caller gave away. */
  async function pretend(t: TestContext, folder: DataFolder, options: object | null): Promise<{ heard: string }> {
    const seen = { heard: '' };
    const server = net.createServer((raw) => {
      raw.on('error', () => {});
      if (options === null) return;
      const socket = new TLSSocket(raw, { isServer: true, ...SUITE, ...options });
      socket.on('error', () => {});
      socket.on('data', (chunk: Buffer) => { seen.heard += chunk.toString(); });
    });
    await new Promise<void>((resolve) => { server.listen(addressOf(folder), resolve); });
    t.after(() => { server.close(); });
    return seen;
  }

  it('without the key hears nothing', async (t) => {
    const folder = setUp();
    const seen = await pretend(t, folder, { pskCallback: () => randomBytes(32) });
    assert.deepEqual((await call(folder)).result, { ok: false, reason: 'not_accepted' });
    assert.equal(seen.heard, '');
  });

  it('that shows a certificate instead hears nothing, whatever the certificate is worth', async (t) => {
    const folder = setUp();
    const seen = await pretend(t, folder, selfSigned('taskwarrant'));
    // First that it would work with anybody who believes certificates.
    const { seen: believer, socket } = strange(folder, {});
    t.after(() => { socket.destroy(); });
    await until(() => seen.heard === 'hello');
    assert.equal(believer.secure, true);
    for (const setting of ['1', '0']) {
      process.env['NODE_TLS_REJECT_UNAUTHORIZED'] = setting;
      t.after(() => { delete process.env['NODE_TLS_REJECT_UNAUTHORIZED']; });
      assert.deepEqual((await call(folder)).result, { ok: false, reason: 'not_accepted' }, setting);
    }
    assert.equal(seen.heard, 'hello');
  });

  it('that never answers is given up', async (t) => {
    const folder = setUp();
    await pretend(t, folder, null);
    assert.deepEqual((await call(folder, a, 200)).result, { ok: false, reason: 'no_answer' });
  });

  it('that closes every connection is no absent one: something is there', async (t) => {
    const folder = setUp();
    const server = net.createServer((raw) => { raw.on('error', () => {}).destroy(); });
    await new Promise<void>((resolve) => { server.listen(addressOf(folder), resolve); });
    t.after(() => { server.close(); });
    assert.deepEqual((await call(folder, a, 300)).result, { ok: false, reason: 'no_answer' });
  });
});

describe('a service that comes and goes', () => {
  it('is not running before it listens and after it closed, and everybody is told', async (t) => {
    const folder = setUp();
    assert.deepEqual((await call(folder)).result, { ok: false, reason: 'not_running' });
    const { listener, visitors } = await echo(t, folder);
    const caller = await call(folder);
    await caller.ask('hi');
    await listener.close();
    await until(() => caller.events.closed > 0 && visitors[0]?.closed === true);
    assert.deepEqual([caller.events.closed, visitors[0]?.closed], [1, true]);
    assert.deepEqual((await call(folder)).result, { ok: false, reason: 'not_running' });
  });

  it('can close on somebody who no longer listens', async (t) => {
    const folder = setUp();
    const { visitors } = await echo(t, folder);
    const { seen, socket } = strange(folder, { key: readKey(folder, a) ?? assert.fail() });
    await until(() => seen.text !== '');
    t.after(() => { socket.destroy(); });
    socket.pause();
    visitors[0]?.channel.write(Buffer.alloc(4 * 1024 * 1024)).catch(() => {});
    visitors[0]?.channel.close();
    await until(() => visitors[0]?.closed === true);
  });

  it('hears it when a caller goes', async (t) => {
    const folder = setUp();
    const { visitors } = await echo(t, folder);
    const caller = await call(folder);
    await caller.ask('hi');
    assert.ok(caller.result.ok);
    caller.result.channel.close();
    await until(() => visitors[0]?.closed === true);
    caller.result.channel.close();
  });

  it('that drops the first ones at the door is tried again, with the right one that follows', async (t) => {
    const folder = setUp();
    const context = { isServer: true, ...SUITE, pskCallback: () => readKey(folder, a) };
    let came = 0;
    const server = net.createServer((raw) => {
      came += 1;
      raw.on('error', () => {});
      if (came < 4) raw.destroy();
      else new TLSSocket(raw, context).on('error', () => {}).resume();
    });
    await new Promise<void>((resolve) => { server.listen(addressOf(folder), resolve); });
    t.after(() => { server.close(); });
    const { result } = await call(folder);
    assert.deepEqual([result.ok, came], [true, 4]);
    if (result.ok) result.channel.close();
  });

  it('says so when its name is taken', async (t) => {
    if (!ON_WINDOWS) return;
    const folder = setUp();
    await echo(t, folder);
    await assert.rejects(listen(folder, () => assert.fail()), (error) => error instanceof LocalProblem && /another program/.test(error.message));
  });

  it('starts over whatever a crash left behind', async (t) => {
    if (ON_WINDOWS) return;
    const folder = setUp();
    writeFileSync(path.join(folder.path, 'service.sock'), '');
    await echo(t, folder);
    assert.equal(await (await call(folder)).ask('hi'), `${a}:hi`);
  });
});

describe('a flood', () => {
  it('of connections that say nothing: only so many stay, and a real one gets in', async (t) => {
    const folder = setUp();
    await echo(t, folder);
    const silent = Array.from({ length: 100 }, () => net.connect(addressOf(folder)).on('error', () => {}).resume());
    t.after(() => { for (const socket of silent) socket.destroy(); });
    const during = await call(folder, OPERATOR);
    assert.equal(await during.ask('lock'), `${OPERATOR}:lock`);
    const began = performance.now();
    await until(() => silent.filter(({ destroyed }) => !destroyed).length <= UNPROVEN.atOnce);
    assert.ok(performance.now() - began < UNPROVEN.ms / 2, 'not only because their time was up');
    assert.equal(await (await call(folder, OPERATOR)).ask('again'), `${OPERATOR}:again`);
  });

  it('of slow ones: whoever has proven nothing goes after a while', async () => {
    const folder = setUp();
    const listener = await listen(folder, () => assert.fail(), { atOnce: 64, ms: 100 });
    const silent = net.connect(addressOf(folder)).on('error', () => {}).resume();
    const { seen } = strange(folder, { key: readKey(folder, a) ?? assert.fail(), quiet: true });
    const began = performance.now();
    await until(() => silent.destroyed && seen.closed);
    assert.ok(performance.now() - began < 2_000 && seen.secure);
    await listener.close();
  });

  it('of new ones without a pause, silent or with a wrong key for the same name: a real one still gets in', async (t) => {
    const folder = setUp();
    const { visitors } = await echo(t, folder);
    let isOver = false;
    let came = 0;
    const silent = () => {
      if (isOver) return;
      came += 1;
      net.connect(addressOf(folder)).on('error', () => {}).on('close', silent).resume();
    };
    const wrong = () => {
      if (isOver) return;
      came += 1;
      strange(folder, { identity: OPERATOR, key: randomBytes(32) }).socket.on('close', wrong);
    };
    for (let count = 0; count < 80; count++) silent();
    for (let count = 0; count < 20; count++) wrong();
    for (let count = 0; count < 10; count++) assert.equal(await (await call(folder, OPERATOR)).ask('lock'), `${OPERATOR}:lock`, `call ${count}`);
    isOver = true;
    assert.ok(came > 200, `a flood, and not ${came}`);
    assert.equal(visitors.length, 10);
  });
});
