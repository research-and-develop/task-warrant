/** The vault as the service uses it: open in memory from an unlock until the session is closed, and otherwise not readable. */
import type { Place, ServerFacts } from '../core/servers/server.ts';
import type { Login } from '../core/servers/login.ts';
import { keyOf } from '../ssh/index.ts';
import type { VaultContent, VaultServer } from './content.ts';

export const placesIn = (content: VaultContent): readonly Place[] => content.map(({ name, login, secrets }) => ({ name, hasLogin: login !== null, secrets: Object.keys(secrets) }));

export class Vault {
  #content: VaultContent | null = null;

  /** Also for a new content while it is open. */
  open(content: VaultContent): void {
    this.#content = content;
  }

  /** What already runs keeps what it was given. */
  close(): void {
    this.#content = null;
  }

  get isOpen(): boolean {
    return this.#content !== null;
  }

  get places(): readonly Place[] {
    return placesIn(this.#content ?? []);
  }

  get servers(): readonly ServerFacts[] {
    return this.#content?.map(factsOf) ?? [];
  }

  secretOf(target: string, secret: string): string | null {
    const server = this.#content?.find(({ name }) => name === target);
    return server === undefined ? null : valueOf(server, secret);
  }

  loginTo(target: string): Login | null {
    const server = this.#content?.find(({ name }) => name === target);
    return server === undefined ? null : loginOf(server);
  }
}

export const factsOf = ({ name, login, secrets }: VaultServer): ServerFacts => ({ name, login: login?.to ?? null, secrets: Object.keys(secrets).sort() });

export const valueOf = ({ secrets }: VaultServer, secret: string): string | null => (Object.hasOwn(secrets, secret) ? (secrets[secret] ?? null) : null);

export function loginOf({ login }: VaultServer): Login | null {
  const key = login === null ? null : keyOf(login.key.private);
  if (login === null || key === null) return null;
  const { user, address, port, identity, is_old: isOld } = login.to;
  return { user, address, port, identity, isOld, key };
}
