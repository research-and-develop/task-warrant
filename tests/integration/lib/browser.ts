/** A real browser without a window, steered over its own protocol, with a passkey in software. Nothing is downloaded for it. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Readable, Writable } from 'node:stream';
import type { TestContext } from 'node:test';

const PLACES = [
  ...['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'],
  ...['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge'],
];

interface Reply {
  readonly id?: number;
  readonly method?: string;
  readonly params?: { readonly sessionId?: string };
  readonly result?: { readonly [name: string]: unknown };
  readonly error?: { readonly message: string };
}

const STEP_MS = 10_000;
const ANSWER_MS = 20_000;
const LOOK_MS = 30;

export class Tab {
  readonly #ask: (method: string, params?: object) => Promise<Reply['result']>;
  readonly #isOpen: () => Promise<boolean>;
  #authenticator = '';

  constructor(ask: Tab['ask'], isOpen: () => Promise<boolean>) {
    this.#ask = ask;
    this.#isOpen = isOpen;
  }

  /** It has closed itself. */
  async isGone(): Promise<void> {
    for (const giveUp = performance.now() + STEP_MS; await this.#isOpen(); await new Promise((resolve) => setTimeout(resolve, LOOK_MS))) {
      if (performance.now() > giveUp) assert.fail('the tab is still open');
    }
  }

  ask(method: string, params?: object): Promise<Reply['result']> {
    return this.#ask(method, params);
  }

  /** The value of an expression, as a click of a person would run it. */
  async js(expression: string): Promise<unknown> {
    const answer = await this.#ask('Runtime.evaluate', { expression, userGesture: true, awaitPromise: true, returnByValue: true });
    return (answer?.['result'] as { readonly value?: unknown } | undefined)?.value;
  }

  async until(expression: string, what = expression): Promise<unknown> {
    const giveUp = performance.now() + STEP_MS;
    // A page that is just being replaced gives no answer. The next one does.
    const look = () => this.js(expression).catch((error: unknown) => {
      if (!/navigated or closed|context was destroyed|find context/i.test(String(error))) throw error;
    });
    for (let value = await look(); ; value = await look()) {
      if (value !== undefined && value !== false && value !== null && value !== '') return value;
      if (performance.now() > giveUp) assert.fail(`never: ${what}\n${String(await this.js('document.body.innerText'))}`);
      await new Promise((resolve) => setTimeout(resolve, LOOK_MS));
    }
  }

  async goTo(address: string): Promise<void> {
    await this.#ask('Page.navigate', { url: address });
    await this.until(`location.href.startsWith(${JSON.stringify(address)}) && document.readyState === 'complete'`, address);
  }

  /** As if this page were the first one in the tab, which a tab that a program opens begins with. */
  async forgetsBefore(): Promise<void> {
    await this.#ask('Page.resetNavigationHistory');
    await this.until('history.length === 1');
  }

  /** What the page says at its end. */
  says = (text: string): Promise<unknown> => this.until(`document.getElementById('says')?.textContent.includes(${JSON.stringify(text)})`, text);

  /** As a keyboard does it, into whatever has the focus. */
  async type(text: string): Promise<void> {
    await this.#ask('Input.insertText', { text });
  }

  async press(key: 'Enter' | 'Tab'): Promise<void> {
    const code = key === 'Enter' ? 13 : 9;
    const about = { key, code: key, windowsVirtualKeyCode: code };
    await this.#ask('Input.dispatchKeyEvent', { type: 'keyDown', ...about, ...(key === 'Enter' ? { text: '\r' } : {}) });
    // The key may just have closed the tab.
    await this.#ask('Input.dispatchKeyEvent', { type: 'keyUp', ...about }).catch(() => {});
  }

  /** `verifies`: whether it asks for a finger. */
  async withPasskeys({ verifies = true } = {}): Promise<void> {
    await this.#ask('WebAuthn.enable');
    const answer = await this.#ask('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: verifies } });
    this.#authenticator = String(answer?.['authenticatorId']);
  }

  async passkeys(): Promise<number> {
    const answer = await this.#ask('WebAuthn.getCredentials', { authenticatorId: this.#authenticator });
    return (answer?.['credentials'] as readonly unknown[]).length;
  }
}

/** Ends with the test, and takes its profile along. */
export async function openTab(t: Pick<TestContext, 'after'>): Promise<Tab> {
  const executable = process.env['TWARRANT_TEST_BROWSER'] ?? PLACES.find((place) => existsSync(place)) ?? assert.fail('these tests need Chrome, Chromium or Edge; TWARRANT_TEST_BROWSER can name one');
  const profile = mkdtempSync(path.join(tmpdir(), 'tw-browser-'));
  const child = spawn(executable, ['--headless=new', '--remote-debugging-pipe', '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--disable-background-networking', `--user-data-dir=${profile}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  const ended = new Promise((resolve) => void child.once('close', resolve).once('error', resolve));
  const waiting = new Map<number, { readonly session: string | undefined; readonly settle: (reply: Reply) => void }>();
  const [toBrowser, fromBrowser] = [child.stdio[3] as Writable, child.stdio[4] as Readable];
  toBrowser.on('error', () => {});
  t.after(async () => {
    child.kill();
    await ended;
    rmSync(profile, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  });
  let unread = '';
  fromBrowser.setEncoding('utf8').on('data', (text: string) => {
    const messages = (unread + text).split('\0');
    unread = messages.pop() ?? '';
    for (const message of messages) {
      const reply = JSON.parse(message) as Reply;
      if (reply.id !== undefined) waiting.get(reply.id)?.settle(reply);
      // About one time in a hundred the browser never answers what was asked of a tab that closes (tried on 2026-12-31).
      if (reply.method === 'Target.detachedFromTarget') for (const { session, settle } of [...waiting.values()]) if (session !== undefined && session === reply.params?.sessionId) settle({ error: { message: 'the tab is closed' } });
    }
  });
  let last = 0;
  const ask = (session?: string) => (method: string, params: object = {}): Promise<Reply['result']> =>
    new Promise((resolve, reject) => {
      const id = (last += 1);
      const settle = ({ result, error }: Reply): void => {
        clearTimeout(late);
        waiting.delete(id);
        if (error === undefined) resolve(result);
        else reject(new Error(`${method}: ${error.message}`));
      };
      const late = setTimeout(() => settle({ error: { message: 'the browser gave no answer' } }), ANSWER_MS);
      waiting.set(id, { session, settle });
      toBrowser.write(`${JSON.stringify({ id, method, params, ...(session === undefined ? {} : { sessionId: session }) })}\0`);
    });
  const target = await ask()('Target.createTarget', { url: 'about:blank' });
  const attached = await ask()('Target.attachToTarget', { targetId: target?.['targetId'], flatten: true });
  const isOpen = async () => ((await ask()('Target.getTargets'))?.['targetInfos'] as readonly { readonly targetId: string }[]).some(({ targetId }) => targetId === target?.['targetId']);
  return new Tab(ask(String(attached?.['sessionId'])), isOpen);
}
