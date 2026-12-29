/** A sign-in in simulated time, with cheap settings for Argon2id and a disk that a test can break. */
import assert from 'node:assert/strict';

import type { Purpose } from '../../../src/core/operator/desk.ts';
import { appCode, SignIn, stepAt } from '../../../src/sign-in/index.ts';
import type { Attempt, Grant } from '../../../src/sign-in/index.ts';
import { FakeRuntime } from '../service/fakes.ts';

export const CHEAP = { memoryKib: 128, passes: 1, lanes: 1 };
export const PASSWORD = 'correct horse battery staple';
export const MINUTE = 60_000;
export const yes = (): boolean => true;

export class Disk {
  bytes: Uint8Array | null = null;
  works = true;
  writes = 0;
  /** Runs while a write is on its way. */
  during = (): void => {};

  readonly store = async (bytes: Uint8Array): Promise<boolean> => {
    this.writes += 1;
    await Promise.resolve();
    this.during();
    if (this.works) this.bytes = bytes;
    return this.works;
  };
}

export function signInOf(disk: Disk, runtime: FakeRuntime) {
  const wrong: string[] = [];
  const clock = { wall: () => runtime.time, elapsed: () => runtime.elapsed(), after: (ms: number, run: () => void) => runtime.after(ms, run) };
  return { wrong, signIn: new SignIn({ stored: disk.bytes, store: disk.store, clock, onWrong: (reason) => { wrong.push(reason); }, settings: CHEAP }) };
}

/** Argon2id works outside the event loop, so settling once is not enough. */
export async function finished<T>(work: Promise<T>, runtime: FakeRuntime): Promise<T> {
  let done = false;
  const watched = work.finally(() => { done = true; });
  watched.catch(() => {});
  while (!done) {
    await new Promise((resolve) => setTimeout(resolve, 1));
    if (runtime.isDueWithin(1_000)) await runtime.advance(1_000);
  }
  return watched;
}

export class Phone {
  secret: Uint8Array = new Uint8Array();
  recovery: readonly string[] = [];
  readonly #runtime: FakeRuntime;

  constructor(runtime: FakeRuntime) {
    this.#runtime = runtime;
  }

  /** The code of now, or of so many steps later. */
  code(steps = 0): string {
    return appCode(this.secret, stepAt(this.#runtime.time) + steps);
  }

  /** Goes on until its code is a new one. */
  async nextCode(): Promise<string> {
    await this.#runtime.advance(30_000);
    return this.code();
  }
}

export const granted = (attempt: Attempt): Grant => (attempt.status === 'signed_in' ? attempt.grant : assert.fail(`not signed in: ${attempt.status}`));

/** Set up, with the code of the moment used. */
export async function ready() {
  const [disk, runtime] = [new Disk(), new FakeRuntime()];
  const { signIn, wrong } = signInOf(disk, runtime);
  const phone = new Phone(runtime);
  const begun = signIn.beginSetUp(PASSWORD) ?? assert.fail('no setup');
  phone.secret = begun.secret;
  phone.recovery = signIn.confirmApp(begun.grant, phone.code()) as readonly string[];
  assert.equal(await signIn.confirmRecovery(begun.grant, phone.recovery[0] ?? '', yes), 'done');
  const attempt = (code: string, { password = PASSWORD, purpose = 'unlock' as Purpose, by = signIn } = {}) => finished(by.attempt(purpose, password, code), runtime);
  return { disk, runtime, signIn, wrong, phone, attempt, again: () => signInOf(disk, runtime) };
}
