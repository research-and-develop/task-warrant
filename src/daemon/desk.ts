import type { JournalEvent } from '../core/journal/events.ts';
import { type Answers, APP, type Asked, type Factor, MAX_AGENTS, type Offer, type OperatorDesk, type PagePurpose, type SignedIn } from '../core/operator/desk.ts';
import { type End, isRunning } from '../core/policy/end.ts';
import type { Demo } from '../demo/index.ts';
import type { ScriptStore } from '../local/index.ts';
import { base32, type Changed, type Grant, isGoodPassword, type PageAttempt, type PageSignIn, type SignedInAttempt, type SignIn, whyNotAdd } from '../sign-in/index.ts';
import { ScriptDesk } from './script-desk.ts';

export interface DeskParts {
  readonly signIn: SignIn;
  readonly demo: Demo;
  /** Null: this service has no page. `label` is what a new passkey is called in the place that keeps it. */
  readonly page: { readonly address: string; readonly signIn: PageSignIn; label(name: string): string } | null;
  /** Where the copies of trusted scripts are. */
  readonly scripts: ScriptStore;
  /** The names of all agents that have a key now. */
  keys(): readonly string[];
}

type What = Extract<JournalEvent, { readonly type: 'sign-in-changed' }>['what'];

const MINUTE = 60_000;
/** Of each kind of agent that stays closed. */
const SHOWN = 20;
const OVER = { status: 'over' } as const;

/** What one connection of the operator can do after a sign-in. It ends with the connection. */
export class Desk implements OperatorDesk {
  readonly #parts: DeskParts;
  #isClosed = false;
  #isAsking = false;
  #grant: Grant | null = null;
  #factor: Factor = 'none';
  #scripts: ScriptDesk | null = null;
  #attempt: PageAttempt | null = null;
  #offered: { readonly agents: readonly string[]; readonly end: End } | null = null;

  constructor(parts: DeskParts) {
    this.#parts = parts;
  }

  /** Or about to be: somebody may be typing the password into the page. */
  get isSignedIn(): boolean {
    return this.#signedIn() !== null || this.#attempt?.isOver === false;
  }

  closed(): void {
    this.#isClosed = true;
    this.#attempt?.end('over');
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

  async offer({ who, minutes }: Asked['offer']): Promise<Answers['offer']> {
    const { signIn, demo, keys } = this.#parts;
    const mine = this.#signedIn();
    const before = mine === null ? null : signIn.contentFor(mine);
    if (mine?.purpose !== 'unlock' || before === null) return OVER;
    this.#offered = null;
    const all = keys();
    const wanted = who === 'all' ? all : who === 'last' ? all.filter((name) => before.agents.includes(name)) : [...new Set(who)];
    const without = wanted.filter((name) => !all.includes(name));
    if (without.length > 0) return { status: 'no_key', agents: without };
    if (wanted.length > MAX_AGENTS) return { status: 'too_many_agents' };
    const end: End = minutes === null ? 'never' : demo.operator.now() + minutes * MINUTE;
    if (wanted.length > 0) this.#offered = { agents: wanted, end };
    return {
      ...shown(wanted, all, before.known),
      environment: demo.environment,
      allows: demo.allows.map(({ operation, targets }) => ({ operation, targets })),
      until: end === 'never' ? end : new Date(end).toISOString(),
      running: this.#now().running,
    };
  }

  async open(): Promise<Answers['open']> {
    const { signIn, demo } = this.#parts;
    const [mine, offered] = [this.#signedIn(), this.#offered];
    if (mine === null || offered === null || !isRunning(offered.end, demo.operator.now())) return OVER;
    this.#offered = null;
    if (!demo.operator.open(offered.end, demo.warrantsFor(offered.agents, offered.end), this.#factor)) {
      signIn.drop(mine);
      return { status: 'not_recorded' };
    }
    // It is open. Nobody has to wait until the next proposal is written.
    void signIn.remember(mine, offered.agents);
    return { status: 'open' };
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

  #now(): Pick<SignedIn, 'session' | 'running'> {
    const { session, jobs } = this.#parts.demo.operator.view();
    return { session: session.state, running: jobs.filter(({ status }) => status === 'running' || status === 'cancelling').length };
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
    const { signIn, scripts: store, demo: { operator } } = this.#parts;
    this.#scripts = grant.purpose === 'trust' ? new ScriptDesk({ signIn, store, now: () => operator.now(), record: (event) => operator.record(event) }, grant) : null;
  }

  #welcome({ factor, recoveryLeft, wrong }: SignedInAttempt): SignedIn {
    return { status: 'signed_in', factor, recovery_left: recoveryLeft, wrong_passwords: wrong.passwords, wrong_codes: wrong.codes, wrong_passkeys: wrong.passkeys, ...this.#now() };
  }

  /** Runs right before a change is written: it takes back what was given under the old sign-in. */
  #recording(what: What): () => boolean {
    const { operator } = this.#parts.demo;
    return () => {
      void operator.lock();
      return operator.record({ type: 'sign-in-changed', what });
    };
  }

  #ended<S extends Changed | 'wrong' | 'unknown' | 'last' | 'no_recovery'>(status: S): { readonly status: S } {
    if (status === 'not_saved') this.#parts.demo.operator.record({ type: 'sign-in-changed', what: 'not-saved' });
    return { status };
  }
}

/** Who gets something, and who doesn't. Those that stay closed are cut short, those that open never are. */
function shown(agents: readonly string[], all: readonly string[], known: readonly string[]): Pick<Offer, 'status' | 'agents' | 'added' | 'closed' | 'fresh' | 'more'> {
  const isKnown = (name: string) => known.includes(name);
  const rest = all.filter((name) => !agents.includes(name));
  const [closed, fresh] = [rest.filter(isKnown).slice(0, SHOWN), rest.filter((name) => !isKnown(name)).slice(0, SHOWN)];
  return { status: 'offer', agents, added: agents.filter((name) => !isKnown(name)), closed, fresh, more: rest.length - closed.length - fresh.length };
}
