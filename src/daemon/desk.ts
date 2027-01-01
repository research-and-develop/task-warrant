import type { JournalEvent } from '../core/journal/events.ts';
import { type Answers, APP, type Asked, type Factor, type OperatorDesk, type PagePurpose, type SignedIn } from '../core/operator/desk.ts';
import { isRunning } from '../core/policy/end.ts';
import { base32 } from '../kit/base32/index.ts';
import type { Environment } from '../environment/index.ts';
import type { ChecksumStore, ScriptStore } from '../local/index.ts';
import { type Changed, type Grant, isGoodPassword, type PageAttempt, type PageSignIn, type SignedInAttempt, type SignIn, whyNotAdd } from '../sign-in/index.ts';
import type { Vault } from '../vault/index.ts';
import type { TryLogin } from './login-check.ts';
import { type Offered, offerFor, workIn } from './offer.ts';
import { type ScriptDesk, scriptDeskFor } from './script-desk.ts';
import { VaultDesks } from './vault-desks.ts';
import type { VaultKeeper } from './vault-keeper.ts';

export interface DeskParts {
  readonly signIn: SignIn;
  readonly environment: Environment;
  /** Null: this service has no page. `label` is what a new passkey is called in the place that keeps it. */
  readonly page: { readonly address: string; readonly signIn: PageSignIn; label(name: string): string } | null;
  /** Where the copies of trusted scripts are. */
  readonly scripts: ScriptStore;
  /** Reads and changes the vault that lies there. */
  readonly keeper: VaultKeeper;
  /** For the file of a backup that comes back. */
  readonly inbox: ChecksumStore;
  /** The one that is open while a session is. */
  readonly vault: Vault;
  readonly tryLogin: TryLogin;
  /** The names of all agents that have a key now. */
  keys(): readonly string[];
  after(ms: number, run: () => void): () => void;
}

type What = Extract<JournalEvent, { readonly type: 'sign-in-changed' }>['what'];

const OVER = { status: 'over' } as const;

/** What one connection of the operator can do after a sign-in. It ends with the connection. */
export class Desk implements OperatorDesk {
  readonly #parts: DeskParts;
  readonly #vault: VaultDesks;
  #isClosed = false;
  #isAsking = false;
  #grant: Grant | null = null;
  #factor: Factor = 'none';
  #scripts: ScriptDesk | null = null;
  #attempt: PageAttempt | null = null;
  #offered: Offered | null = null;

  constructor(parts: DeskParts) {
    this.#parts = parts;
    this.#vault = new VaultDesks(parts);
  }

  /** Or about to be: somebody may be typing the password into the page. */
  get isSignedIn(): boolean {
    return this.#signedIn() !== null || this.#attempt?.isOver === false;
  }

  closed(): void {
    this.#isClosed = true;
    this.#attempt?.end('over');
    this.#vault.close();
    if (this.#grant !== null) this.#parts.signIn.drop(this.#grant);
  }

  async sign_in({ purpose, password, code }: Asked['sign_in']): Promise<Answers['sign_in']> {
    // One place in the line for each connection. Our own commands never ask twice.
    if (this.#isAsking) throw new Error('one at a time');
    this.#isAsking = true;
    try {
      const attempt = await this.#parts.signIn.attempt(purpose, password, code, () => !this.#isClosed);
      if (attempt.status === 'paused') return { status: 'paused', until: new Date(attempt.until).toISOString() };
      if (attempt.status !== 'signed_in') return attempt;
      this.#enter(attempt);
      return this.#welcome(attempt);
    } finally {
      this.#isAsking = false;
    }
  }

  async page({ purpose }: Asked['page']): Promise<Answers['page']> {
    const { page, signIn } = this.#parts;
    const { is } = signIn.state;
    if (is !== 'ready') return { status: is === 'none' ? 'not_set_up' : 'damaged' };
    if (page === null || this.#isClosed) return { status: 'no_page' };
    this.#attempt?.end('replaced');
    this.#attempt = page.signIn.begin({
      purpose,
      signedIn: (attempt) => {
        this.#enter(attempt);
      },
    });
    return { status: 'page', address: `${page.address}/#${this.#attempt.key}`, words: this.#attempt.words };
  }

  async page_result(): Promise<Answers['page_result']> {
    const result = (await this.#attempt?.signedIn()) ?? 'over';
    return typeof result === 'string' ? { status: result } : this.#welcome(result);
  }

  async passkey({ name }: Asked['passkey']): Promise<Answers['passkey']> {
    const [mine, { page, signIn }] = [this.#signedIn('passkey'), this.#parts];
    const content = mine === null ? null : signIn.contentFor(mine);
    if (content === null || page === null) return OVER;
    const why = whyNotAdd(content, name);
    if (why !== null) return { status: why };
    return this.#attempt?.make({ name, label: page.label(name), record: this.#recording('passkey-added'), ended: (changed) => void this.#ended(changed) }) === true ? { status: 'waiting' } : OVER;
  }

  async passkey_result(): Promise<Answers['passkey_result']> {
    return { status: (await this.#attempt?.changed()) ?? 'over' };
  }

  async factors(): Promise<Answers['factors']> {
    const mine = this.#signedIn('second-factor');
    const content = mine === null ? null : this.#parts.signIn.contentFor(mine);
    if (content === null) return OVER;
    const passkeys = content.passkeys.map(({ name, added }) => ({ name, added: new Date(added).toISOString() }));
    return { status: 'factors', app: content.secret !== null, passkeys, recovery_left: content.recovery.length };
  }

  async remove_factor({ name }: Asked['remove_factor']): Promise<Answers['remove_factor']> {
    const mine = this.#signedIn();
    return mine === null ? OVER : this.#ended(await this.#parts.signIn.removeFactor(mine, name, this.#recording(name === APP ? 'app-removed' : 'passkey-removed')));
  }

  async offer(asked: Asked['offer']): Promise<Answers['offer']> {
    const mine = this.#signedIn();
    const before = mine === null ? null : this.#parts.signIn.contentFor(mine);
    if (mine?.purpose !== 'unlock' || before === null) return OVER;
    const { answer, offered } = offerFor(asked, before, this.#parts, workIn(this.#parts.environment).running);
    this.#offered = offered;
    return answer;
  }

  async open(): Promise<Answers['open']> {
    const { signIn, environment, vault, keeper } = this.#parts;
    const [mine, offered] = [this.#signedIn(), this.#offered];
    if (mine === null || offered === null || !isRunning(offered.end, environment.operator.now())) return OVER;
    this.#offered = null;
    const mark = keeper.markFor(mine) ?? null, book = keeper.read(mark);
    if (typeof book === 'string') return { status: book };
    // Before anything opens: a lock that comes meanwhile must not find it opened behind its back.
    const copy = mark === null ? null : await keeper.copyOf(book, mark);
    if (this.#signedIn() !== mine) return OVER;
    if (!environment.operator.open(offered.end, environment.warrantsFor(offered.agents, offered.end, offered.choice), this.#factor)) {
      signIn.drop(mine);
      return { status: 'not_recorded' };
    }
    vault.open(book, copy);
    // It is open. Nobody has to wait until the next proposal is written.
    void signIn.remember(mine, offered.agents);
    return { status: 'open', copy };
  }

  async set_up({ password }: Asked['set_up']): Promise<Answers['set_up']> {
    const { signIn } = this.#parts;
    const { is } = signIn.state;
    if (is !== 'none') return { status: is === 'ready' ? 'exists' : 'damaged' };
    const begun = signIn.beginSetUp(password);
    if (begun === null) return { status: 'bad_password' };
    this.#take(begun.grant);
    return { status: 'secret', secret: base32(begun.secret) };
  }

  async new_factor(): Promise<Answers['new_factor']> {
    const mine = this.#signedIn();
    const secret = mine === null ? null : this.#parts.signIn.beginFactor(mine);
    return secret === null ? OVER : { status: 'secret', secret: base32(secret) };
  }

  async confirm_app({ code }: Asked['confirm_app']): Promise<Answers['confirm_app']> {
    const mine = this.#signedIn();
    const codes = mine === null ? 'over' : this.#parts.signIn.confirmApp(mine, code);
    return typeof codes === 'string' ? { status: codes } : { status: 'recovery', codes };
  }

  async confirm_recovery({ code }: Asked['confirm_recovery']): Promise<Answers['confirm_recovery']> {
    const mine = this.#signedIn();
    if (mine === null) return OVER;
    return this.#ended(await this.#parts.signIn.confirmRecovery(mine, code, this.#recording(mine.purpose === 'set-up' ? 'set-up' : 'second-factor-new')));
  }

  async factor_off(): Promise<Answers['factor_off']> {
    const mine = this.#signedIn();
    return mine === null ? OVER : this.#ended(await this.#parts.signIn.turnFactorOff(mine, this.#recording('second-factor-off')));
  }

  async password({ password }: Asked['password']): Promise<Answers['password']> {
    if (!isGoodPassword(password)) return { status: 'bad_password' };
    const mine = this.#signedIn();
    return mine === null ? OVER : this.#ended(await this.#parts.signIn.changePassword(mine, password, this.#recording('password')));
  }

  async script(input: Asked['script']): Promise<Answers['script']> {
    return this.#scripts?.take(input) ?? OVER;
  }

  async trust(): Promise<Answers['trust']> {
    return this.#scripts?.trust() ?? OVER;
  }

  async untrust(input: Asked['untrust']): Promise<Answers['untrust']> {
    return this.#scripts?.untrust(input) ?? OVER;
  }

  server(input: Asked['server']): Promise<Answers['server']> {
    return this.#vault.server(input);
  }

  backup(input: Asked['backup']): Promise<Answers['backup']> {
    return this.#vault.backup(input);
  }

  #signedIn(purpose?: PagePurpose): Grant | null {
    const grant = this.#grant;
    return grant !== null && (purpose === undefined || grant.purpose === purpose) && this.#parts.signIn.isValid(grant) ? grant : null;
  }

  #take(grant: Grant): void {
    if (this.#isClosed) this.#parts.signIn.drop(grant);
    else this.#grant = grant;
  }

  #enter({ grant, factor }: SignedInAttempt): void {
    this.#take(grant);
    [this.#factor, this.#offered] = [factor, null];
    this.#vault.enter(grant);
    this.#scripts = grant.purpose === 'trust' ? scriptDeskFor(this.#parts, grant) : null;
  }

  #welcome({ factor, recoveryLeft, wrong }: SignedInAttempt): SignedIn {
    return { status: 'signed_in', factor, recovery_left: recoveryLeft, wrong_passwords: wrong.passwords, wrong_codes: wrong.codes, wrong_passkeys: wrong.passkeys, ...workIn(this.#parts.environment) };
  }

  /** Runs right before a change is written: it takes back what was given under the old sign-in. */
  #recording(what: What): () => boolean {
    const { operator } = this.#parts.environment;
    return () => {
      void operator.lock();
      return operator.record({ type: 'sign-in-changed', what });
    };
  }

  #ended<S extends Changed | 'wrong' | 'unknown' | 'last' | 'no_recovery'>(status: S): { readonly status: S } {
    if (status === 'not_saved') this.#parts.environment.operator.record({ type: 'sign-in-changed', what: 'not-saved' });
    return { status };
  }
}
