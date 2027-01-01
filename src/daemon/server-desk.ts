/** Changes servers and their secrets for whoever signed in for that. Checks everything again that the command says. */
import type { JournalEvent } from '../core/journal/events.ts';
import type { Answers } from '../core/operator/desk.ts';
import type { AskedServer } from '../core/servers/asked.ts';
import type { TrustedScript } from '../core/scripts/trusted.ts';
import type { Login } from '../core/servers/login.ts';
import type { Grant, SignIn } from '../sign-in/index.ts';
import { lineOf } from '../ssh/index.ts';
import { factsOf, loginOf, type VaultContent, type VaultServer, withEnds, withLogin, withoutSecret, withoutServer, withSecret, withServer } from '../vault/index.ts';
import type { DeskParts } from './desk.ts';
import type { TryLogin } from './login-check.ts';
import type { VaultKeeper } from './vault-keeper.ts';

export interface ServerDeskParts {
  readonly signIn: SignIn;
  readonly keeper: VaultKeeper;
  readonly tryLogin: TryLogin;
  /** Those that are trusted now. */
  scripts(): readonly TrustedScript[];
  /** Ends every job on this server. */
  stopOn(server: string): void;
  after(ms: number, run: () => void): () => void;
}

type Change = Omit<Extract<JournalEvent, { readonly type: 'servers-changed' }>, 'type'>;
type Answer = Answers['server'];

/** So long somebody may take to put our key on the server, and then try it without another sign-in. */
const TO_TRY_MS = 10 * 60_000;
const [OVER, UNKNOWN, NO_LOGIN] = [{ status: 'over' }, { status: 'unknown' }, { status: 'no_login' }] as const;

/** One for each sign-in. */
export class ServerDesk {
  readonly #parts: ServerDeskParts;
  readonly #grant: Grant;
  readonly #stop = new AbortController();
  readonly #forgetAtLock: () => void;
  /** The way into the server that was just added or changed. The sign-in is over by then. */
  #made: { readonly name: string; readonly login: Login; forget(): void } | null = null;

  constructor(parts: ServerDeskParts, grant: Grant) {
    this.#parts = parts;
    this.#grant = grant;
    this.#forgetAtLock = parts.signIn.whenLocked(() => {
      this.close();
    });
  }

  /** The connection is gone, or everything was locked. */
  close(): void {
    this.#forgetAtLock();
    this.#forget();
    this.#stop.abort();
  }

  async ask(asked: AskedServer): Promise<Answer> {
    if (asked.do === 'try' && this.#made?.name === asked.name) return { status: 'tried', ...(await this.#parts.tryLogin(asked.name, this.#made.login, this.#stop.signal)), is_new: false, copy: null };
    const mark = this.#parts.keeper.markFor(this.#grant);
    if (mark === undefined) return OVER;
    const read = this.#parts.keeper.read(mark);
    // Or adding one server would silently throw all others away.
    if (typeof read === 'string' && !(asked.do === 'add' && asked.anew && read === 'vault_damaged')) return { status: read };
    const content = typeof read === 'string' ? [] : read.servers;
    const server = 'name' in asked ? content.find(({ name }) => name === asked.name) : undefined;
    switch (asked.do) {
      case 'look':
        return server === undefined ? UNKNOWN : { status: 'server', line: lineFor(server), facts: factsOf(server) };
      case 'try':
        return server === undefined ? UNKNOWN : this.#try(server, content);
      case 'add':
        return this.#keep(withServer(content, asked.name, asked.login), { what: 'added', servers: [asked.name], secret: null }, asked.anew);
      case 'change':
        return this.#keep(withLogin(content, asked.name, asked.login), { what: 'changed', servers: [asked.name], secret: null });
      case 'remove': {
        const answer = await this.#keep(withoutServer(content, asked.name), { what: 'removed', servers: [asked.name], secret: null });
        if (answer.status !== 'done') return answer;
        // From here on nothing can start there, so nothing is missed.
        this.#parts.stopOn(asked.name);
        return { ...answer, line: server === undefined ? null : lineFor(server), missing: [] };
      }
      case 'secret': {
        const { name, value, servers } = asked;
        const next = value === null ? withoutSecret(content, servers, name) : withSecret(content, servers, name, value, asked.ends);
        return this.#keep(next, { what: value === null ? 'secret-removed' : 'secret-set', servers, secret: name });
      }
      case 'ends':
        return this.#keep(withEnds(content, asked.servers, asked.name, asked.ends), { what: 'secret-end', servers: asked.servers, secret: asked.name });
    }
  }

  async #keep(next: VaultContent | 'exists' | 'unknown' | 'too_many' | 'bad_secret', change: Change, isAnew = false): Promise<Answer> {
    if (typeof next === 'string') return { status: next };
    const { keeper } = this.#parts;
    const mark = keeper.markFor(this.#grant);
    if (mark === undefined) return OVER;
    const before = keeper.read(mark);
    // Only who begins another gets past a damaged one. That has a key of its own and no backup.
    if (typeof before === 'string' && !(isAnew && before === 'vault_damaged')) return { status: before };
    const [backup, from] = typeof before === 'string' ? [null, null] : [before.backup, mark];
    const kept = await keeper.keep(this.#grant, { servers: next, backup }, from, { type: 'servers-changed', ...change });
    if (kept.status !== 'done') return kept;
    const server = next.find(({ name }) => name === change.servers[0]);
    if (server === undefined || change.secret !== null) return { ...kept, line: null, missing: [] };
    this.#remember(server);
    return { ...kept, line: lineFor(server), missing: this.#missingOn(server) };
  }

  /** One with the old exchange may have been upgraded: the better one is tried first, and then the exception is over. */
  async #try(server: VaultServer, content: VaultContent): Promise<Answer> {
    const [login, to] = [loginOf(server), server.login?.to];
    if (login === null || to === undefined) return NO_LOGIN;
    const { tryLogin } = this.#parts;
    if (!to.is_old) return { status: 'tried', ...(await tryLogin(server.name, login, this.#stop.signal)), is_new: false, copy: null };
    const better = await tryLogin(server.name, { ...login, isOld: false }, this.#stop.signal);
    if (better.result === 'old_exchange') return { status: 'tried', ...(await tryLogin(server.name, login, this.#stop.signal)), is_new: false, copy: null };
    if (better.result !== 'ready') return { status: 'tried', ...better, is_new: false, copy: null };
    const kept = await this.#keep(withLogin(content, server.name, { ...to, is_old: false }), { what: 'changed', servers: [server.name], secret: null });
    return kept.status === 'done' ? { status: 'tried', ...better, is_new: true, copy: kept.copy } : kept;
  }

  #missingOn({ login, secrets }: VaultServer): readonly string[] {
    const wanted = this.#parts.scripts().filter(({ header }) => login !== null || header.login === null).flatMap(({ header }) => header.secrets);
    return [...new Set(wanted)].filter((name) => !Object.hasOwn(secrets, name)).sort().slice(0, 100);
  }

  #remember(server: VaultServer): void {
    this.#forget();
    const login = loginOf(server);
    if (login === null || this.#stop.signal.aborted) return;
    this.#made = { name: server.name, login, forget: this.#parts.after(TO_TRY_MS, () => {
      this.#made = null;
    }) };
  }

  #forget(): void {
    this.#made?.forget();
    this.#made = null;
  }
}

export const serverDeskFor = ({ signIn, keeper, tryLogin, environment, after }: DeskParts, grant: Grant): ServerDesk => new ServerDesk({
  ...{ signIn, keeper, tryLogin, after, scripts: () => environment.scripts() },
  stopOn: (server) => {
    environment.operator.stopOn(server);
  },
}, grant);

function lineFor(server: VaultServer): string | null {
  const login = loginOf(server);
  return login === null ? null : lineOf(login.key);
}
