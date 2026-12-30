import type { PagePurpose } from '../core/operator/desk.ts';
import { readCode } from './codes.ts';
import { withoutFactor, withPasskey } from './factors.ts';
import { judge, type Proof } from './judge.ts';
import { NewFactor } from './new-factor.ts';
import type { Attempt, Changed, Grant, SignInParts } from './parts.ts';
import { HARD, type HardSettings, isGoodPassword, keyOf, newSalt } from './password.ts';
import { bytesOf, type Content, countsOf, fileOf, NONE_WRONG, openPart, type Passkey, seal, type SealedFile, unseal } from './sealed-file.ts';
import { waitUntil } from './timed.ts';
import { Turns } from './turns.ts';
import { Wrongs } from './wrongs.ts';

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
const LASTS: Readonly<Record<Grant['purpose'], number>> = { unlock: 2 * MINUTE, password: 10 * MINUTE, 'second-factor': 10 * MINUTE, passkey: 10 * MINUTE, 'set-up': 10 * MINUTE };
/** Every wrong answer comes after the same time, whatever was wrong. */
const WRONG_MS = 1_000;
const NOBODY: Content = { secret: null, recovery: [], last_step: 0, agents: [], known: [], passkeys: [] };

/** Password and second factor. At most one person is signed in, and one attempt is looked at at a time. */
export class SignIn {
  readonly #parts: SignInParts;
  readonly #settings: HardSettings;
  readonly #wrongs: Wrongs;
  readonly #turns = new Turns();
  readonly #whenLocked = new Set<() => void>();
  #file: SealedFile | 'none' | 'damaged';
  #current: Current | null = null;
  /** Goes up with every lock. What began before one doesn't count after it. */
  #locks = 0;
  #isStopped = false;

  constructor(parts: SignInParts) {
    this.#parts = parts;
    this.#settings = parts.settings ?? HARD;
    this.#file = parts.stored === null ? 'none' : (fileOf(parts.stored) ?? 'damaged');
    this.#wrongs = new Wrongs(parts.clock, typeof this.#file === 'string' ? null : this.#file);
  }

  /** What anybody may know. The ids of the passkeys are random, and a browser needs them. */
  get state(): { readonly is: 'none' | 'damaged' | 'ready'; readonly app: boolean; readonly passkeys: readonly string[] } {
    const file = this.#file;
    if (typeof file === 'string') return { is: file, app: false, passkeys: [] };
    return file.version === 1 ? { is: 'ready', app: file.second_factor === 'on', passkeys: [] } : { is: 'ready', app: file.app === 'on', passkeys: file.passkeys };
  }

  /** `isWanted`: false once whoever asked is gone, so that a flood leaves no queue behind. */
  attempt(purpose: PagePurpose, password: string, proof: Proof, isWanted: () => boolean = () => true): Promise<Attempt> {
    const locks = this.#locks;
    const counts = () => isWanted() && locks === this.#locks && !this.#isStopped;
    return this.#turns.take(async () => (counts() ? this.#check(purpose, password, proof, counts) : { status: 'interrupted' }));
  }

  /** Calls `run` at the next lock, until what comes back is called. */
  whenLocked(run: () => void): () => void {
    this.#whenLocked.add(run);
    return () => void this.#whenLocked.delete(run);
  }

  /** A lock: nobody is signed in any more, and nobody who is on the way will be. */
  interrupt(): void {
    this.#locks += 1;
    this.#leave();
    for (const run of [...this.#whenLocked]) run();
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

  /** What was in the seal: who an unlock was for, and the factors. */
  contentFor(grant: Grant): Content | null {
    return this.#of(grant)?.content ?? null;
  }

  /** The one thing of an unlock was done. If this can't be kept, only the next proposal is an old one. */
  async remember(grant: Grant, agents: readonly string[]): Promise<void> {
    const current = this.#of(grant);
    if (current === null) return;
    this.#leave();
    const known = [...new Set([...agents, ...current.content.known])].slice(0, 1_000);
    const revision = this.#file;
    await this.#turns.take(async () => {
      // Somebody signed in meanwhile: writing this content now would bring back a code that was used.
      if (this.#file === revision && typeof revision !== 'string' && current.key !== null) await this.#save(revision, countsOf(revision), { ...current.content, agents, known }, current.key);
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
    return this.#change(grant, { ...current.content, secret: null, recovery: [], last_step: 0, passkeys: [] }, null, record);
  }

  /** Only for one that has proven itself, by whoever signed in for this. */
  async addPasskey(grant: Grant, passkey: Omit<Passkey, 'added'>, record: () => boolean): Promise<Changed> {
    const current = this.#of(grant);
    if (current?.grant.purpose !== 'passkey') return 'over';
    const content = withPasskey(current.content, { ...passkey, added: this.#parts.clock.wall() });
    return content === null ? 'over' : this.#change(grant, content, null, record);
  }

  /** `name`: of a passkey, or `app`. */
  async removeFactor(grant: Grant, name: string, record: () => boolean): Promise<Changed | Exclude<ReturnType<typeof withoutFactor>, Content>> {
    const current = this.#of(grant);
    if (current?.grant.purpose !== 'second-factor') return 'over';
    const content = withoutFactor(current.content, name);
    return typeof content === 'string' ? content : this.#change(grant, content, null, record);
  }

  async #check(purpose: PagePurpose, password: string, proof: Proof, counts: () => boolean): Promise<Attempt> {
    const { clock } = this.#parts;
    const file = this.#file;
    if (typeof file === 'string') return { status: file === 'none' ? 'not_set_up' : 'damaged' };
    const canBeGuessed = typeof proof === 'string' && readCode(proof).kind !== 'recovery' && (this.state.app || this.state.passkeys.length > 0);
    const until = canBeGuessed ? this.#wrongs.pausedUntil : null;
    if (until !== null) return { status: 'paused', until };

    const began = clock.elapsed();
    const key = await keyOf(password, Buffer.from(file.salt, 'base64'), { memoryKib: file.memory_kib, passes: file.passes, lanes: file.lanes });
    const content = unseal(file, key);
    const right = content === null ? 'wrong-password' : judge(content, proof, clock.wall());
    if (typeof right === 'string') {
      if (right === 'wrong-password') this.#wrongs.password();
      else if (right !== 'used-code' && content !== null) await this.#keepCount(file, right === 'wrong-code' ? this.#wrongs.code(file) : this.#wrongs.passkey(file), content, key);
      if (right !== 'used-code') this.#parts.onWrong(right);
      await waitUntil(began + WRONG_MS, clock);
      return { status: 'wrong' };
    }
    if (!counts()) return { status: 'interrupted' };
    // A change uses up a recovery code at its end, or an interruption could cost the last one. The wrong attempts are told now, so they go now.
    const isLater = right.factor === 'recovery_code' && purpose !== 'unlock';
    if (!(await this.#save(file, NONE_WRONG, isLater && content !== null ? content : right.content, key)) && !isLater) return { status: 'not_saved' };
    // Whoever else is signed in holds an older content. Writing that would bring this code back.
    this.#leave();
    if (!counts()) return { status: 'interrupted' };
    const grant = this.#begin(purpose, { key, content: right.content, password: '', factor: null });
    return { status: 'signed_in', grant, factor: right.factor, recoveryLeft: right.content.recovery.length, wrong: this.#wrongs.told() };
  }

  /** It counts here also when it can't be written. */
  async #keepCount(file: SealedFile, counts: ReturnType<typeof countsOf>, content: Content, key: Uint8Array): Promise<void> {
    if (!(await this.#save(file, counts, content, key))) this.#file = seal(openPart(file, content, counts), content, key);
  }

  /** `password`: a new one, or null to keep the key. */
  #change(grant: Grant, content: Content, password: string | null, record: () => boolean): Promise<Changed> {
    return this.#turns.take(async () => {
      const salt = newSalt();
      const key = password === null ? (this.#of(grant)?.key ?? null) : await keyOf(password, salt, this.#settings);
      const file = this.#file;
      // Looked at again: others had their turn, and a lock may have come.
      if (this.#of(grant) === null || key === null || file === 'damaged' || (file === 'none') !== (grant.purpose === 'set-up')) return 'over';
      if (!record()) return 'not_recorded';
      this.#leave();
      const { memoryKib: memory_kib, passes, lanes } = this.#settings;
      const hard = password === null && file !== 'none' ? file : { memory_kib, passes, lanes, salt: Buffer.from(salt).toString('base64') };
      return (await this.#save(hard, NONE_WRONG, content, key)) ? 'done' : 'not_saved';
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

  async #save(hard: Parameters<typeof openPart>[0], counts: ReturnType<typeof countsOf>, content: Content, key: Uint8Array): Promise<boolean> {
    const file = seal(openPart(hard, content, counts), content, key);
    if (!(await this.#parts.store(bytesOf(file)))) return false;
    this.#file = file;
    return true;
  }
}
