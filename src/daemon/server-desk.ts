/** Changes servers and their secrets for whoever signed in for that. Checks everything again that the command says. */
import type { JournalEvent } from '../core/journal/events.ts';
import type { Answers } from '../core/operator/desk.ts';
import type { AskedServer } from '../core/servers/asked.ts';
import type { TrustedScript } from '../core/scripts/trusted.ts';
import type { Login } from '../core/servers/login.ts';
import type { ChecksumStore } from '../local/index.ts';
import type { Grant, SignIn } from '../sign-in/index.ts';
import { lineOf } from '../ssh/index.ts';
import { factsOf, loginOf, openVault, sealVault, type Vault, type VaultContent, type VaultMark, type VaultServer, withLogin, withoutSecret, withoutServer, withSecret, withServer } from '../vault/index.ts';
import type { DeskParts } from './desk.ts';
import type { TryLogin } from './login-check.ts';

export interface ServerDeskParts {
  readonly signIn: SignIn;
  readonly store: ChecksumStore;
  /** That of the service, which may be open. */
  readonly vault: Vault;
  readonly tryLogin: TryLogin;
  /** Those that are trusted now. */
  scripts(): readonly TrustedScript[];
  /** False: it could not be written down. */
  record(event: JournalEvent): boolean;
  /** Ends every job on this server. */
  stopOn(server: string): void;
  after(ms: number, run: () => void): () => void;
}

type Change = Omit<Extract<JournalEvent, { readonly type: 'servers-changed' }>, 'type'>;
type Answer = Answers['server'];

/** So long somebody may take to put our key on the server, and then try it without another sign-in. */
const TO_TRY_MS = 10 * 60_000;
const [OVER, UNKNOWN, NO_LOGIN] = [{ status: 'over' }, { status: 'unknown' }, { status: 'no_login' }] as const;

/** What the vault holds for this mark: empty when there never was one, null when it is damaged or gone. */
export const contentIn = (store: Pick<ChecksumStore, 'read'>, mark: VaultMark | null): VaultContent | null => (mark === null ? [] : openVault(store.read(mark.checksum), mark));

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
    if (asked.do === 'try' && this.#made?.name === asked.name) return { status: 'tried', ...(await this.#parts.tryLogin(asked.name, this.#made.login, this.#stop.signal)), is_new: false };
    const mark = this.#mark();
    if (mark === undefined) return OVER;
    const read = contentIn(this.#parts.store, mark);
    // Or adding one server would silently throw all others away.
    if (read === null && !(asked.do === 'add' && asked.anew)) return { status: 'vault_damaged' };
    const content = read ?? [];
    const server = 'name' in asked ? content.find(({ name }) => name === asked.name) : undefined;
    switch (asked.do) {
      case 'look':
        return server === undefined ? UNKNOWN : { status: 'server', line: lineFor(server), facts: factsOf(server) };
      case 'try':
        return server === undefined ? UNKNOWN : this.#try(server, content);
      case 'add':
        return this.#keep(withServer(content, asked.name, asked.login), { what: 'added', servers: [asked.name], secret: null }, read === null ? null : mark);
      case 'change':
        return this.#keep(withLogin(content, asked.name, asked.login), { what: 'changed', servers: [asked.name], secret: null }, mark);
      case 'remove': {
        const answer = await this.#keep(withoutServer(content, asked.name), { what: 'removed', servers: [asked.name], secret: null }, mark);
        if (answer.status !== 'done') return answer;
        // From here on nothing can start there, so nothing is missed.
        this.#parts.stopOn(asked.name);
        return { ...answer, line: server === undefined ? null : lineFor(server), missing: [] };
      }
      case 'secret': {
        const { name, value, servers } = asked;
        const next = value === null ? withoutSecret(content, servers, name) : withSecret(content, servers, name, value);
        return this.#keep(next, { what: value === null ? 'secret-removed' : 'secret-set', servers, secret: name }, mark);
      }
    }
  }

  /** The file first, then the seal, which makes it count, and only then the old file goes. */
  async #keep(next: VaultContent | 'exists' | 'unknown' | 'too_many' | 'bad_secret', change: Change, mark: VaultMark | null): Promise<Answer> {
    if (typeof next === 'string') return { status: next };
    const { signIn, store, vault, record } = this.#parts;
    const sealed = sealVault(next, mark?.key ?? null);
    if (sealed === null) return { status: 'too_many' };
    if (!(await store.keep(sealed.mark.checksum, sealed.bytes))) return { status: 'not_saved' };
    const status = await signIn.keepVault(this.#grant, sealed.mark, () => record({ type: 'servers-changed', ...change }));
    if (status === 'not_saved') record({ type: 'servers-changed', ...change, what: 'not-saved' });
    if (status !== 'done') return { status };
    store.keepOnly(new Set([sealed.mark.checksum]));
    // At once for whoever works now, as with a new version of a script.
    if (vault.isOpen) vault.open(next);
    const server = next.find(({ name }) => name === change.servers[0]);
    if (server === undefined || change.secret !== null) return { status, line: null, missing: [] };
    this.#remember(server);
    return { status, line: lineFor(server), missing: this.#missingOn(server) };
  }

  /** One with the old exchange may have been upgraded: the better one is tried first, and then the exception is over. */
  async #try(server: VaultServer, content: VaultContent): Promise<Answer> {
    const [login, to] = [loginOf(server), server.login?.to];
    if (login === null || to === undefined) return NO_LOGIN;
    const { tryLogin } = this.#parts;
    if (!to.is_old) return { status: 'tried', ...(await tryLogin(server.name, login, this.#stop.signal)), is_new: false };
    const better = await tryLogin(server.name, { ...login, isOld: false }, this.#stop.signal);
    if (better.result === 'old_exchange') return { status: 'tried', ...(await tryLogin(server.name, login, this.#stop.signal)), is_new: false };
    if (better.result !== 'ready') return { status: 'tried', ...better, is_new: false };
    const kept = await this.#keep(withLogin(content, server.name, { ...to, is_old: false }), { what: 'changed', servers: [server.name], secret: null }, this.#mark() ?? null);
    return kept.status === 'done' ? { status: 'tried', ...better, is_new: true } : kept;
  }

  #missingOn({ login, secrets }: VaultServer): readonly string[] {
    const wanted = this.#parts.scripts().filter(({ header }) => login !== null || header.login === null).flatMap(({ header }) => header.secrets);
    return [...new Set(wanted)].filter((name) => !Object.hasOwn(secrets, name)).sort().slice(0, 100);
  }

  /** Undefined: nobody is signed in any more. */
  #mark(): VaultMark | null | undefined {
    return this.#parts.signIn.contentFor(this.#grant)?.vault;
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

export const serverDeskFor = ({ signIn, vaultStore, vault, tryLogin, environment, after }: DeskParts, grant: Grant): ServerDesk => new ServerDesk({
  ...{ signIn, store: vaultStore, vault, tryLogin, after, scripts: () => environment.scripts() },
  record: (event) => environment.operator.record(event),
  stopOn: (server) => {
    environment.operator.stopOn(server);
  },
}, grant);

function lineFor(server: VaultServer): string | null {
  const login = loginOf(server);
  return login === null ? null : lineOf(login.key);
}

/** At the start: what a crash left. Without a vault in the sign-in nothing is removed: the sign-in that belongs to it may be put back. */
export function tidyVault(store: ChecksumStore, { vault }: SignIn['state']): void {
  if (vault !== null) store.keepOnly(new Set([vault]));
}
