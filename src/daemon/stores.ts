/** The places in the folder of the service for everything about the vault, and what works with them. */
import { systemClock } from '../cli/clock.ts';
import { dayOf } from '../cli/time-text.ts';
import type { JournalEvent } from '../core/journal/events.ts';
import { checksumStore, computerName, type DataFolder, INBOX, OUTBOX } from '../local/index.ts';
import type { SignIn } from '../sign-in/index.ts';
import { MAX_VAULT_BYTES, type Vault } from '../vault/index.ts';
import { EndWatch } from './end-watch.ts';
import { tidyVault, VaultKeeper } from './vault-keeper.ts';

const placeFor = (folder: DataFolder, name: string) => checksumStore(folder, name, 2 * MAX_VAULT_BYTES);

/** Also removes what a crash left there. */
export function vaultSide(folder: DataFolder, signIn: SignIn, vault: Vault, record: (event: JournalEvent) => boolean) {
  const stores = { store: placeFor(folder, 'vault'), outbox: placeFor(folder, OUTBOX), inbox: placeFor(folder, INBOX) };
  tidyVault(stores, signIn.state);
  return {
    inbox: stores.inbox,
    keeper: new VaultKeeper({ signIn, ...stores, vault, computer: computerName(), now: () => Date.now(), record }),
    ends: new EndWatch({ vault, today: () => dayOf(Date.now()), record, after: (ms, run) => systemClock.after(ms, run) }),
  };
}
