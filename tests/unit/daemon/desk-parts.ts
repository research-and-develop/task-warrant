/** What a desk needs besides, for tests about something else. Nothing here reaches a server. */
import assert from 'node:assert/strict';

import type { DeskParts } from '../../../src/daemon/desk.ts';
import { DEMO_PLACES } from '../../../src/demo/index.ts';
import { createEnvironment, type EnvironmentParts } from '../../../src/environment/index.ts';
import { Vault } from '../../../src/vault/index.ts';
import { Shelf } from '../scripts/shelf.ts';

export const noServers = (): Pick<DeskParts, 'vault' | 'vaultStore' | 'tryLogin' | 'after'> => ({ vault: new Vault(), vaultStore: new Shelf(), tryLogin: () => assert.fail('nobody tries a login'), after: () => () => {} });

export const demoWith = (parts: Pick<EnvironmentParts, 'scripts' | 'runner' | 'runtime' | 'journal'>) => createEnvironment({ name: 'demo', places: () => DEMO_PLACES, ...parts });
