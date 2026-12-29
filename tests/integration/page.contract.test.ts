/** contracts/v1/service.md, the page: in a real browser, with a passkey in software, and a real terminal beside it. */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, it, type TestContext } from 'node:test';

import { openTab, type Tab } from './lib/browser.ts';
import type { Person } from './lib/person.ts';
import { type Place, placeWithPage } from './lib/service-process.ts';
import type { Typing } from './lib/terminal.ts';

async function setUp(t: TestContext, passkeys = {}): Promise<Place & { readonly tab: Tab }> {
  const all = placeWithPage(t, '0', 'claude');
  const [said, tab] = await Promise.all([all.service().ready, openTab(t)]);
  assert.match(said, /serving the demo/);
  await Promise.all([all.person.setsUp(), tab.withPasskeys(passkeys)]);
  return { ...all, tab };
}

/** A browser sets the cursor a moment after everything is loaded. */
async function shows(tab: Tab, address: string): Promise<void> {
  await tab.goTo(`${address}/`);
  await tab.until("document.activeElement?.id === 'number'");
}

/** Types what the terminal shows and what the person knows, with the keyboard alone. */
async function signsIn(tab: Tab, person: Person, { address, number }: { readonly address: string; readonly number: string }, how: 'code' | 'passkey' = 'code'): Promise<void> {
  await shows(tab, address);
  await tab.type(number);
  await tab.until("document.activeElement?.id === 'password'");
  await tab.type(person.password);
  await tab.press('Enter');
  if (how === 'code') {
    await tab.until("document.activeElement?.id === 'code'");
    await tab.type(person.code());
    await tab.press('Enter');
  }
  await tab.says('Signed in');
}

const click = (tab: Tab, id: string): Promise<unknown> => tab.js(`document.getElementById('${id}').click()`);

async function done(typing: Typing, exitCode = 0): Promise<string> {
  const { exitCode: actual, output } = await typing.ended;
  assert.equal(actual, exitCode, output);
  return output;
}

async function adds(tab: Tab, person: Person, name: string): Promise<void> {
  const typing = person.runs('second-factor', 'add', name);
  await signsIn(tab, person, await person.pageOf(typing));
  await typing.shows('Enter adds the passkey');
  typing.type('\r');
  await tab.until("!document.getElementById('making').hidden");
  await tab.until("document.activeElement?.id === 'make'");
  await tab.press('Enter');
  await tab.until("document.getElementById('make').textContent === 'Use the passkey' && document.activeElement?.id === 'make'");
  await tab.press('Enter');
  await tab.says('The passkey is added');
  assert.match(await done(typing), new RegExp(`The passkey "${name}" is added, and everything is locked`));
}

async function unlocks(tab: Tab, person: Person, how: 'code' | 'passkey'): Promise<void> {
  const typing = person.runs('unlock', '--all');
  await signsIn(tab, person, await person.asksForPage(typing), how);
  await typing.shows('Enter opens it');
  typing.type('\r');
  assert.match(await done(typing), /open for claude/);
}

describe('page contract v1', { concurrency: 3 }, () => {
  it('password and code there, the offer and Enter here: with the keyboard alone', async (t) => {
    const { person, tab, twarrant } = await setUp(t);
    const typing = person.runs('unlock', '--all');
    await signsIn(tab, person, await person.asksForPage(typing));
    await typing.shows('Enter opens it');
    assert.match(twarrant('status').stdout, /session +locked/, 'the page alone opens nothing');
    typing.type('\r');
    await done(typing);
    assert.match(twarrant('status').stdout, /session +open/);
  });

  it('a passkey is added and unlocks; the app can go then; the last factor can\'t', async (t) => {
    const { person, tab, twarrant } = await setUp(t);
    await adds(tab, person, 'laptop');
    await unlocks(tab, person, 'passkey');
    assert.match(twarrant('status').stdout, /session +open/);
    const listed = person.runs('second-factor');
    await signsIn(tab, person, await person.asksForPage(listed), 'passkey');
    assert.match(await done(listed), /App +yes\nPasskeys +laptop +added [^\n]+\nRecovery codes +8 left/);
    const removed = person.runs('second-factor', 'remove', 'app');
    await signsIn(tab, person, await person.asksForPage(removed), 'passkey');
    await removed.shows('This change locks');
    removed.type('\r');
    await removed.shows('Enter removes the app');
    removed.type('\r');
    assert.match(await done(removed), /Codes from the app don't count any more/);
    await unlocks(tab, person, 'passkey');
    const last = person.runs('second-factor', 'remove', 'laptop');
    await last.shows('takes a recovery code');
    await signsIn(tab, person, await person.asksForPage(last), 'passkey');
    await last.shows('This change locks');
    last.type('\r');
    await last.shows('Enter removes the passkey');
    last.type('\r');
    assert.match((await done(last, 1)).replaceAll(/\s/g, ''), /thatisthelastone/);
    assert.match(twarrant('audit', '--json').stdout, /"what":"passkey_added"[^]*"factor":"passkey"[^]*"what":"app_removed"/);
  });

  it('another number ends the attempt; the terminal shows a new one, and the same page takes it', async (t) => {
    const { person, tab } = await setUp(t);
    const typing = person.runs('unlock', '--all');
    const { address, number } = await person.asksForPage(typing);
    await shows(tab, address);
    await tab.js("document.getElementById('number').value = '10'; document.getElementById('number').dispatchEvent(new Event('input'))");
    assert.deepEqual([await tab.js("document.getElementById('number').value"), await tab.js("document.getElementById('number').disabled")], ['', false], 'what a password manager fills in there is no number');
    await tab.type(number === '10' ? '11' : '10');
    await tab.says('That was not the number');
    const again = await person.pageOf(typing);
    await tab.type(again.number);
    await tab.until("document.activeElement?.id === 'password'");
    typing.type('\u{3}');
    assert.match(await done(typing, 1), /nothing was opened or changed/);
    await tab.type(person.password);
    await tab.press('Enter');
    await tab.type(person.code());
    await tab.press('Enter');
    await tab.says('This sign-in is over');
  });

  it('without a finger, a face or a PIN there is no passkey, and nothing is changed', async (t) => {
    const { person, tab } = await setUp(t, { verifies: false });
    const typing = person.runs('second-factor', 'add', 'laptop');
    await signsIn(tab, person, await person.pageOf(typing));
    await typing.shows('Enter adds the passkey');
    typing.type('\r');
    await tab.until("!document.getElementById('making').hidden");
    await click(tab, 'make');
    await tab.says('No passkey was made');
    typing.type('\u{3}');
    // The window breaks the line anywhere.
    assert.match((await done(typing, 1)).replaceAll(/\s/g, ''), /didnotsaythatthepasskeyisadded,itdoesnotcount/);
  });

  it('a false page on another port gets an answer from the passkey that is worth nothing, and can\'t show ours in a frame', async (t) => {
    const { person, tab, twarrant } = await setUp(t);
    await adds(tab, person, 'laptop');
    const typing = person.runs('unlock', '--all');
    const { address, number } = await person.asksForPage(typing);
    // The worst case: it runs on this computer, so it can write any header, and somebody typed everything into it.
    const ask = async (path: string, body: object) => {
      const response = await fetch(`${address}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', origin: address, 'sec-fetch-site': 'same-origin' }, body: JSON.stringify(body) });
      return await response.json() as Record<string, unknown>;
    };
    const stolen = await ask('/number', { number });
    assert.equal(stolen['status'], 'open');
    const server = createServer((request, response) => void response.writeHead(200, { 'content-type': 'text/html' }).end(request.url === '/' ? `<iframe src="${address}/"></iframe><iframe src="/other"></iframe>` : 'other')).listen(0, 'localhost');
    t.after(() => { server.close(); server.closeAllConnections(); });
    await new Promise((resolve) => void server.once('listening', resolve));
    await tab.goTo(`http://localhost:${(server.address() as AddressInfo).port}/`);
    const answer = await tab.js(`(async () => {
      const bytes = (text) => Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
      const text = (buffer) => btoa(String.fromCharCode(...new Uint8Array(buffer))).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
      const { id, response } = await navigator.credentials.get({ publicKey: { challenge: bytes('${String(stolen['challenge'])}'), rpId: 'localhost', allowCredentials: [{ type: 'public-key', id: bytes('${String((stolen['ids'] as string[])[0])}') }], userVerification: 'required' } });
      return { id, client: text(response.clientDataJSON), authenticator: text(response.authenticatorData), signature: text(response.signature) };
    })()`);
    assert.ok(typeof answer === 'object' && answer !== null && 'signature' in answer, 'the browser does give one');
    assert.equal((await ask('/answer', { ticket: stolen['ticket'], password: person.password, passkey: answer }))['status'], 'wrong');
    assert.match(twarrant('status').stdout, /session +locked/);
    assert.match(twarrant('audit', '--json').stdout, /"reason":"wrong_passkey"/);
    const frames = JSON.stringify(await tab.ask('Page.getFrameTree'));
    assert.deepEqual([frames.includes('/other"'), frames.includes(`${address}/`)], [true, false], 'a frame shows any page but ours');
    typing.type('\u{3}');
    await done(typing, 1);
  });

  it('a port that is taken leaves the terminal as it was, and the service says so', async (t) => {
    const first = await placeWithPage(t, '0').service().says('Page');
    const port = /Page +http:\/\/localhost:(\d+)/.exec(first)?.[1] ?? assert.fail(first);
    const { service, person } = placeWithPage(t, port);
    const said = await service().says('Page');
    assert.match(said, new RegExp(`Page +NONE: another program has port ${port}`));
    await person.setsUp();
    const typing = person.runs('unlock');
    assert.doesNotMatch(await typing.shows('Password:'), /browser/);
    typing.type('\u{3}');
    await done(typing, 1);
    const adding = person.runs('second-factor', 'add', 'laptop');
    assert.match((await done(adding, 1)).replaceAll(/\s/g, ''), /hasnopage/);
  });
});
