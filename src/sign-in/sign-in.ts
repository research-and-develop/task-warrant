import type { Purpose } from '../core/operator/desk.ts';
import { readCode } from './codes.ts';
import { judge } from './judge.ts';
import { NewFactor } from './new-factor.ts';
import type { Attempt, Changed, Grant, SignInParts, Wrong } from './parts.ts';
import { HARD, type HardSettings, isGoodPassword, keyOf, newSalt } from './password.ts';
import { pauseAfter } from './pause.ts';
import { bytesOf, type Content, fileOf, seal, type SealedFile, unseal } from './sealed-file.ts';

interface Current {
  readonly grant: Grant;
  /** By the time that passes, and by the clock: on Linux the first stands still while a laptop sleeps. */
  readonly until: { readonly elapsed: number; readonly wall: number };
  /** Stops the timer that forgets all this. */
  forget(): void;
  /** Null while there is no sign-in yet. */
  readonly key: Uint8Array | null;
  readonly content: Content;
  readonly password: string;
  factor: NewFactor | null;
}

const MINUTE = 60_000;
/** A new phone takes time. */
const LASTS: Readonly<Record<Grant['purpose'], number>> = { unlock: 2 * MINUTE, password: 10 * MINUTE, 'second-factor': 10 * MINUTE, 'set-up': 10 * MINUTE };
/** Every wrong answer comes after the same time, whatever was wrong. */
const WRONG_MS = 1_000;
const NOBODY: Content = { secret: null, recovery: [], last_step: 0, agents: [], known: [] };

/** Password and second factor. At most one person is signed in, and one attempt is looked at at a time. */
export class SignIn {
  readonly #parts: SignInParts;
  readonly #settings: HardSettings;
  #file: SealedFile | 'none' | 'damaged';
  #current: Current | null = null;
  /** Goes up with every lock. What began before one doesn't count after it. */
  #locks = 0;
  #isStopped = false;
  #pausedUntil = 0;
  #wrong: Wrong = { passwords: 0, codes: 0 };
  #turn: Promise<unknown> = Promise.resolve();

  constructor(parts: SignInParts) {
    this.#parts = parts;
    this.#settings = parts.settings ?? HARD;
    this.#file = parts.stored === null ? 'none' : (fileOf(parts.stored) ?? 'damaged');
    if (typeof this.#file === 'string') return;
    // The clock may have been set meanwhile: never longer than the pause was.
    const left = Math.min(Math.max(this.#file.paused_until - parts.clock.wall(), 0), pauseAfter(this.#file.wrong_codes));
    this.#pausedUntil = parts.clock.elapsed() + left;
    // Whoever restarts the service must not take this warning away.
    this.#wrong = { passwords: 0, codes: this.#file.wrong_codes };
  }

  get state(): { readonly is: 'none' | 'damaged' | 'ready'; readonly secondFactor: boolean } {
    const file = this.#file;
    return typeof file === 'string' ? { is: file, secondFactor: false } : { is: 'ready', secondFactor: file.second_factor === 'on' };
  }

  /** `isWanted`: false once whoever asked is gone, so that a flood leaves no queue behind. */
  attempt(purpose: Purpose, password: string, code: string, isWanted: () => boolean = () => true): Promise<Attempt> {
    const locks = this.#locks;
    const counts = () => isWanted() && locks === this.#locks && !this.#isStopped;
    return this.#inTurn(async () => (counts() ? this.#check(purpose, password, code, counts) : { status: 'interrupted' }));
  }

  /** A lock: nobody is signed in any more, and nobody who is on the way will be. */
  interrupt(): void {
    this.#locks += 1;
    this.#leave();
  }

  /** The end of the service: from here on nobody can sign in. */
  stop(): void {
    this.#isStopped = true;
    this.interrupt();
  }

  isValid(grant: Grant): boolean {
    return this.#of(grant) !== null;
  }

  /** Whoever had it is gone. */
  drop(grant: Grant): void {
    if (this.#current?.grant === grant) this.#leave();
  }

  /** Who the last unlock was for, and who any was for. */
  remembered(grant: Grant): Pick<Content, 'agents' | 'known'> | null {
    return this.#of(grant)?.content ?? null;
  }

  /** The one thing of an unlock was done. If this can't be kept, only the next proposal is an old one. */
  async remember(grant: Grant, agents: readonly string[]): Promise<void> {
    const current = this.#of(grant);
    if (current === null) return;
    this.#leave();
    const known = [...new Set([...agents, ...current.content.known])].slice(0, 1_000);
    const revision = this.#file;
    await this.#inTurn(async () => {
      // Somebody signed in meanwhile: writing this content now would bring back a code that was used.
      if (this.#file === revision && typeof revision !== 'string' && current.key !== null) await this.#save(revision, { ...current.content, agents, known }, current.key);
    });
  }

  /** Null when there is a sign-in already, or the password is too short. */
  beginSetUp(password: string): { readonly grant: Grant; readonly secret: Uint8Array } | null {
    if (this.#file !== 'none' || !isGoodPassword(password)) return null;
    const factor = new NewFactor();
    const grant = this.#begin('set-up', { key: null, content: NOBODY, password, factor });
    return { grant, secret: factor.secret };
  }

  beginFactor(grant: Grant): Uint8Array | null {
    const current = this.#of(grant);
    if (current?.grant.purpose !== 'second-factor') return null;
    current.factor = new NewFactor();
    return current.factor.secret;
  }

  confirmApp(grant: Grant, code: string): readonly string[] | 'wrong' | 'over' {
    const factor = this.#of(grant)?.factor ?? null;
    return factor === null ? 'over' : (factor.confirmApp(code, this.#parts.clock.wall()) ?? 'wrong');
  }

  /** The end of a setup, or of a change of the second factor. `record` runs right before it is written, and can stop it. */
  async confirmRecovery(grant: Grant, code: string, record: () => boolean): Promise<Changed | 'wrong'> {
    const current = this.#of(grant);
    if (current === null || current.factor === null) return 'over';
    const shown = current.factor.confirmRecovery(code);
    if (shown === null) return 'wrong';
    return this.#change(grant, { ...current.content, ...shown }, current.key === null ? current.password : null, record);
  }

  async changePassword(grant: Grant, password: string, record: () => boolean): Promise<Changed> {
    const current = this.#of(grant);
    if (current?.grant.purpose !== 'password' || !isGoodPassword(password)) return 'over';
    return this.#change(grant, current.content, password, record);
  }

  async turnFactorOff(grant: Grant, record: () => boolean): Promise<Changed> {
    const current = this.#of(grant);
    if (current?.grant.purpose !== 'second-factor') return 'over';
    return this.#change(grant, { ...current.content, secret: null, recovery: [], last_step: 0 }, null, record);
  }

  async #check(purpose: Purpose, password: string, typed: string, counts: () => boolean): Promise<Attempt> {
    const { clock } = this.#parts;
    const file = this.#file;
    if (typeof file === 'string') return { status: file === 'none' ? 'not_set_up' : 'damaged' };
    const { kind, code } = readCode(typed);
    const pause = this.#pausedUntil - clock.elapsed();
    if (file.second_factor === 'on' && kind !== 'recovery' && pause > 0) return { status: 'paused', until: Math.ceil(clock.wall() + pause) };

    const began = clock.elapsed();
    const key = await keyOf(password, Buffer.from(file.salt, 'base64'), { memoryKib: file.memory_kib, passes: file.passes, lanes: file.lanes });
    const content = unseal(file, key);
    const right = content === null ? 'wrong-password' : judge(content, kind, code, clock.wall());
    if (typeof right === 'string') {
      if (right === 'wrong-code' && content !== null) await this.#countWrongCode(file, content, key);
      if (right === 'wrong-password') this.#wrong = { ...this.#wrong, passwords: this.#wrong.passwords + 1 };
      if (right !== 'used-code') this.#parts.onWrong(right);
      await this.#until(began + WRONG_MS);
      return { status: 'wrong' };
    }
    if (!counts()) return { status: 'interrupted' };
    // A change writes at its end. Until then a recovery code isn't used up, or an interruption could cost the last one.
    const isLater = right.factor === 'recovery_code' && purpose !== 'unlock';
    if (!isLater) {
      if (!(await this.#save({ ...file, wrong_codes: 0, paused_until: 0 }, right.content, key))) return { status: 'not_saved' };
      // Whoever else is signed in holds an older content. Writing that would bring this code back.
      this.#leave();
      if (!counts()) return { status: 'interrupted' };
    }
    this.#pausedUntil = 0;
    const wrong = this.#wrong;
    this.#wrong = { passwords: 0, codes: 0 };
    const grant = this.#begin(purpose, { key, content: right.content, password: '', factor: null });
    return { status: 'signed_in', grant, factor: right.factor, recoveryLeft: right.content.recovery.length, wrong };
  }

  async #countWrongCode(file: SealedFile, content: Content, key: Uint8Array): Promise<void> {
    const { clock } = this.#parts;
    const wrong_codes = file.wrong_codes + 1;
    const pause = pauseAfter(wrong_codes);
    this.#wrong = { ...this.#wrong, codes: this.#wrong.codes + 1 };
    this.#pausedUntil = clock.elapsed() + pause;
    const next = { ...file, wrong_codes, paused_until: pause === 0 ? 0 : Math.ceil(clock.wall() + pause) };
    // It counts here also when it can't be written.
    if (!(await this.#save(next, content, key))) this.#file = seal(next, content, key);
  }

  /** `password`: a new one, or null to keep the key. */
  #change(grant: Grant, content: Content, password: string | null, record: () => boolean): Promise<Changed> {
    return this.#inTurn(async () => {
      const salt = newSalt();
      const key = password === null ? (this.#of(grant)?.key ?? null) : await keyOf(password, salt, this.#settings);
      const file = this.#file;
      // Looked at again: others had their turn, and a lock may have come.
      if (this.#of(grant) === null || key === null || file === 'damaged' || (file === 'none') !== (grant.purpose === 'set-up')) return 'over';
      if (!record()) return 'not_recorded';
      this.#leave();
      const { memoryKib: memory_kib, passes, lanes } = this.#settings;
      const hard = password === null && file !== 'none' ? file : { memory_kib, passes, lanes, salt: Buffer.from(salt).toString('base64') };
      const open = { version: 1, memory_kib: hard.memory_kib, passes: hard.passes, lanes: hard.lanes, salt: hard.salt, wrong_codes: 0, paused_until: 0 } as const;
      return (await this.#save({ ...open, second_factor: content.secret === null ? 'off' : 'on' }, content, key)) ? 'done' : 'not_saved';
    });
  }

  #begin(purpose: Grant['purpose'], rest: Pick<Current, 'key' | 'content' | 'password' | 'factor'>): Grant {
    this.#leave();
    const { clock } = this.#parts;
    const [grant, lasts]: [Grant, number] = [Object.freeze({ purpose }), LASTS[purpose]];
    const forget = clock.after(lasts, () => void this.drop(grant));
    this.#current = { grant, until: { elapsed: clock.elapsed() + lasts, wall: clock.wall() + lasts }, forget, ...rest };
    return grant;
  }

  /** Forgets who is signed in, with the key and everything else that was unsealed for them. */
  #leave(): void {
    this.#current?.forget();
    this.#current = null;
  }

  #of(grant: Grant): Current | null {
    const current = this.#current;
    const { clock } = this.#parts;
    return current !== null && current.grant === grant && clock.elapsed() < current.until.elapsed && clock.wall() < current.until.wall ? current : null;
  }

  async #save(open: Parameters<typeof seal>[0], content: Content, key: Uint8Array): Promise<boolean> {
    const file = seal(open, content, key);
    if (!(await this.#parts.store(bytesOf(file)))) return false;
    this.#file = file;
    return true;
  }

  #until(elapsed: number): Promise<void> {
    const { clock } = this.#parts;
    return new Promise((resolve) => void clock.after(Math.max(0, Math.ceil(elapsed - clock.elapsed())), resolve));
  }

  /** One after the other: a second one at the same time could use the same code, or write an old state over a new one. */
  #inTurn<T>(run: () => Promise<T>): Promise<T> {
    const mine = this.#turn.then(run);
    this.#turn = mine.catch(() => {});
    return mine;
  }
}
