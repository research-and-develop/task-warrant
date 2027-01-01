/** What a desk needs besides, for tests about something else. Nothing here reaches a server. */
import assert from 'node:assert/strict';

import type { DeskParts } from '../../../src/daemon/desk.ts';
import { DEMO_PLACES } from '../../../src/demo/index.ts';
import { VaultKeeper } from '../../../src/daemon/vault-keeper.ts';
import { createEnvironment, type EnvironmentParts } from '../../../src/environment/index.ts';
import type { SignIn } from '../../../src/sign-in/index.ts';
import { Vault } from '../../../src/vault/index.ts';
import { Shelf } from '../scripts/shelf.ts';

export function noServers(signIn: SignIn): Pick<DeskParts, 'vault' | 'keeper' | 'inbox' | 'tryLogin' | 'after'> {
  const vault = new Vault();
  const keeper = new VaultKeeper({ signIn, store: new Shelf(), outbox: new Shelf(), vault, computer: 'my-pc', now: () => 0, record: () => true });
  return { vault, keeper, inbox: new Shelf(), tryLogin: () => assert.fail('nobody tries a login'), after: () => () => {} };
}

export const demoWith = (parts: Pick<EnvironmentParts, 'scripts' | 'runner' | 'runtime' | 'journal'>) => createEnvironment({ name: 'demo', places: () => DEMO_PLACES, ...parts });
