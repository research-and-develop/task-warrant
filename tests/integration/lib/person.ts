/** The operator of one service, at a real terminal, with a phone and a sheet of recovery codes. Shares no code with the product. */
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';

import { commandUnderTest } from './executable.ts';
import { inTerminal, type Typing } from './terminal.ts';

export const PASSWORD = 'fünf wörter und noch eins';

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/** RFC 6238, written a second time. */
function codeOf(secret: string, step: number): string {
  const bits = [...secret].map((letter) => LETTERS.indexOf(letter).toString(2).padStart(5, '0')).join('');
  const key = Uint8Array.from({ length: Math.floor(bits.length / 8) }, (_, index) => Number.parseInt(bits.slice(8 * index, 8 * index + 8), 2));
  const counter = Buffer.alloc(8);
  counter.writeUInt32BE(step, 4);
  const mac = createHmac('sha1', key).update(counter).digest();
  const number = mac.readUInt32BE((mac.at(-1) ?? 0) % 16) % 2 ** 31;
  return String(number % 1_000_000).padStart(6, '0');
}

/** What the terminal shows for the browser. */
export interface OnPage {
  readonly link: string;
  readonly address: string;
  readonly key: string;
  readonly words: string;
}

export class Person {
  readonly #folder: string;
  readonly #started: (typing: Typing) => void;
  password = PASSWORD;
  secret = '';
  recovery: string[] = [];
  #lastStep = 0;

  constructor(folder: string, started: (typing: Typing) => void) {
    this.#folder = folder;
    this.#started = started;
  }

  /** `twarrant` with this folder, in a terminal. */
  runs(...args: string[]): Typing {
    const typing = inTerminal(commandUnderTest(), [...args, '--data', this.#folder]);
    this.#started(typing);
    return typing;
  }

  /** One that counts now and was not used yet: of the app as long as there is one, then of the sheet. */
  code(): string {
    const now = Math.floor(Date.now() / 30_000);
    // The one before counts too, but not for long: typing it takes a moment.
    const oldest = Math.floor((Date.now() + 10_000) / 30_000) - 1;
    const step = Math.max(oldest, this.#lastStep + 1);
    if (step > now + 1) return this.recovery.pop() ?? assert.fail('no code is left');
    this.#lastStep = step;
    return codeOf(this.secret, step);
  }

  async signsIn(typing: Typing, code = this.code()): Promise<void> {
    await typing.shows('Password:');
    typing.type(`${this.password}\r`);
    await typing.shows('recovery code:');
    typing.type(`${code}\r`);
  }

  /** Presses Enter instead of typing the password. Gives what belongs on the page. */
  async asksForPage(typing: Typing): Promise<OnPage> {
    await typing.shows('in your browser:');
    typing.type('\r');
    return this.pageOf(typing);
  }

  async pageOf(typing: Typing): Promise<OnPage> {
    const shown = await typing.shows('Ctrl+C stops it');
    // Sometimes winpty puts empty rows in between.
    const [, link = '', address = '', key = '', words = ''] = /^Page +((http:\S+)\/#(\S{22}))\s+^Words +([a-z]+ [a-z]+)$/m.exec(shown) ?? assert.fail(shown);
    return { link, address, key, words };
  }

  /** From the QR code to the end, for `setup` and for a new phone. */
  async takesFactor(typing: Typing): Promise<void> {
    const shown = await typing.shows('that the app shows now:');
    this.secret = (/(?:[A-Z2-7]{4} ){7}[A-Z2-7]{4}/.exec(shown)?.[0] ?? '').replaceAll(' ', '');
    assert.match(this.secret, /^[A-Z2-7]{32}$/);
    this.#lastStep = 0;
    typing.type(`${this.code()}\r`);
    this.recovery = (await typing.shows('type one of them:')).match(/[A-Z2-7]{4}(?:-[A-Z2-7]{4}){3}/g) ?? [];
    assert.equal(this.recovery.length, 8);
    typing.type(`${this.recovery[0] ?? ''}\r`);
  }

  async setsUp(): Promise<void> {
    const typing = this.runs('setup');
    await typing.shows('New password:');
    typing.type(`${this.password}\r`);
    await typing.shows('same again:');
    typing.type(`${this.password}\r`);
    await this.takesFactor(typing);
    const { exitCode, output } = await typing.ended;
    assert.equal(exitCode, 0, output);
  }

  /** Trusts so many scripts of a file or a folder, without a look at them. Gives what the command said at the end. */
  async trusts(at: string, count = 1): Promise<string> {
    const typing = this.runs('trust', at);
    for (let one = 0; one < count; one++) {
      await typing.shows('Enter trusts it');
      typing.type('\r');
    }
    await this.signsIn(typing);
    const { exitCode, output } = await typing.ended;
    assert.equal(exitCode, 0, output);
    return output;
  }

  /** A server, or only a name for one. Gives what the command said at the end. */
  async adds(name: string): Promise<string> {
    const typing = this.runs('servers', 'add', name);
    await this.signsIn(typing);
    const { exitCode, output } = await typing.ended;
    assert.equal(exitCode, 0, output);
    return output;
  }

  async gives(secret: string, value: string, ...servers: string[]): Promise<string> {
    const typing = this.runs('secrets', 'set', secret, ...servers);
    await this.signsIn(typing);
    await typing.shows(`${secret} for ${servers.join(', ')}:`);
    typing.type(`${value}\r`);
    await typing.shows('or never:');
    typing.type('never\r');
    const { exitCode, output } = await typing.ended;
    assert.equal(exitCode, 0, output);
    return output;
  }

  /** Signs in and presses Enter. Gives what was shown before that. */
  async unlocks(...args: string[]): Promise<string> {
    const typing = this.runs('unlock', ...args);
    await this.signsIn(typing);
    const shown = await typing.shows('Enter opens it');
    typing.type('\r');
    const { exitCode, output } = await typing.ended;
    assert.equal(exitCode, 0, output);
    return shown;
  }
}
