import type { JournalEvent } from '../core/journal/events.ts';
import { type Answers, type Asked, type Factor, MAX_AGENTS, type Offer, type OperatorDesk, type SignedIn } from '../core/operator/desk.ts';
import { type End, isRunning } from '../core/policy/end.ts';
import type { Demo } from '../demo/index.ts';
import { base32, type Changed, type Grant, isGoodPassword, type SignIn } from '../sign-in/index.ts';

export interface DeskParts {
  readonly signIn: SignIn;
  readonly demo: Demo;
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
  #offered: { readonly agents: readonly string[]; readonly end: End } | null = null;

  constructor(parts: DeskParts) {
    this.#parts = parts;
  }

  get isSignedIn(): boolean {
    return this.#signedIn() !== null;
  }

  closed(): void {
    this.#isClosed = true;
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
      this.#take(attempt.grant);
      [this.#factor, this.#offered] = [attempt.factor, null];
      return { status: 'signed_in', factor: attempt.factor, recovery_left: attempt.recoveryLeft, wrong_passwords: attempt.wrong.passwords, wrong_codes: attempt.wrong.codes, ...this.#now() };
    } finally {
      this.#isAsking = false;
    }
  }

  async offer({ who, minutes }: Asked['offer']): Promise<Answers['offer']> {
    const { signIn, demo, keys } = this.#parts;
    const mine = this.#signedIn();
    const before = mine === null ? null : signIn.remembered(mine);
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

  #now(): Pick<SignedIn, 'session' | 'running'> {
    const { session, jobs } = this.#parts.demo.operator.view();
    return { session: session.state, running: jobs.filter(({ status }) => status === 'running' || status === 'cancelling').length };
  }

  #signedIn(): Grant | null {
    return this.#grant !== null && this.#parts.signIn.isValid(this.#grant) ? this.#grant : null;
  }

  #take(grant: Grant): void {
    if (this.#isClosed) this.#parts.signIn.drop(grant);
    else this.#grant = grant;
  }

  /** Runs right before a change is written: it takes back what was given under the old sign-in. */
  #recording(what: What): () => boolean {
    const { operator } = this.#parts.demo;
    return () => {
      void operator.lock();
      return operator.record({ type: 'sign-in-changed', what });
    };
  }

  #ended<S extends Changed | 'wrong'>(status: S): { readonly status: S } {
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
