/** The one way in which the vault is read and changed. With each change goes a copy for the backup. */
import type { Copy } from '../core/backup/asked.ts';
import { fileNameOf, headOf } from '../core/backup/head.ts';
import type { JournalEvent } from '../core/journal/events.ts';
import type { ChecksumStore } from '../local/index.ts';
import type { Grant, SignIn } from '../sign-in/index.ts';
import { EMPTY, openVault, sealCopy, sealVault, type Vault, type VaultBook, type VaultMark } from '../vault/index.ts';

export interface KeeperParts {
  readonly signIn: SignIn;
  readonly store: ChecksumStore;
  /** Copies that lie ready, each under the checksum of its vault. */
  readonly outbox: ChecksumStore;
  /** That of the service, which may be open. */
  readonly vault: Vault;
  readonly computer: string;
  /** Milliseconds since 1970. */
  now(): number;
  /** False: it could not be written down. */
  record(event: JournalEvent): boolean;
}

export type VaultProblem = 'vault_damaged' | 'vault_newer';
interface Planned { readonly copy: Copy | null; readonly bytes: Uint8Array | null }
type Kept = { readonly status: 'done'; readonly copy: Copy | null } | { readonly status: 'too_many' | 'over' | 'not_recorded' | 'not_saved' };

/** What the vault holds for this mark: nothing when there never was one. */
export function bookIn(store: Pick<ChecksumStore, 'read'>, mark: VaultMark | null): VaultBook | VaultProblem {
  const book = mark === null ? EMPTY : openVault(store.read(mark.checksum), mark);
  return book === 'newer' ? 'vault_newer' : (book ?? 'vault_damaged');
}

export class VaultKeeper {
  readonly #parts: KeeperParts;

  constructor(parts: KeeperParts) {
    this.#parts = parts;
  }

  /** Undefined: nobody is signed in any more. */
  markFor(grant: Grant): VaultMark | null | undefined {
    return this.#parts.signIn.contentFor(grant)?.vault;
  }

  read(mark: VaultMark | null): VaultBook | VaultProblem {
    return bookIn(this.#parts.store, mark);
  }

  /** The file first, then the seal, which makes it count, and only then the old file goes. `before`: what runs right before it counts. */
  async keep(grant: Grant, next: VaultBook, mark: VaultMark | null, event: JournalEvent, before: () => void = () => {}): Promise<Kept> {
    const { signIn, store, vault, record } = this.#parts;
    const book = next.backup === null ? next : { ...next, backup: { ...next.backup, number: next.backup.number + 1 } };
    const sealed = sealVault(book, mark?.key ?? null);
    if (sealed === null) return { status: 'too_many' };
    if (!(await store.keep(sealed.mark.checksum, sealed.bytes))) return { status: 'not_saved' };
    const status = await signIn.keepVault(grant, sealed.mark, () => {
      before();
      return record(event);
    });
    if (status === 'not_saved') record('what' in event && event.type === 'servers-changed' ? { ...event, what: 'not-saved' } : { type: 'backup-changed', what: 'not-saved' });
    if (status !== 'done') return { status };
    store.keepOnly(new Set([sealed.mark.checksum]));
    const planned = this.#plan(book, sealed.mark);
    // At once for whoever works now, as with a new version of a script. Not after the disk: by then somebody else may have changed something.
    if (vault.isOpen) vault.open(book, planned.copy);
    await this.#lay(planned);
    return { status, copy: planned.copy };
  }

  /** Lays the copy ready, unless it is already. If that fails, the command finds none, says so, and the next unlock tries again. */
  async copyOf(book: VaultBook, mark: VaultMark): Promise<Copy | null> {
    const planned = this.#plan(book, mark);
    await this.#lay(planned);
    return planned.copy;
  }

  /** `bytes` null: nothing has to be laid. */
  #plan({ servers, backup }: VaultBook, { checksum }: VaultMark): Planned {
    const { outbox, now, computer } = this.#parts;
    if (backup === null) {
      outbox.keepOnly(new Set());
      return { copy: null, bytes: null };
    }
    const lies = outbox.read(checksum);
    const made = new Date(now()).toISOString();
    const name = lies === null ? null : nameIn(lies);
    return {
      copy: { folder: backup.folder, ready: checksum, name: name ?? fileNameOf({ vault: backup.id, number: backup.number, made }) },
      bytes: name === null ? sealCopy(servers, backup, checksum, made, computer) : null,
    };
  }

  /** Afterwards only that of the vault that counts then stays, which may be a later one. */
  async #lay({ copy, bytes }: Planned): Promise<void> {
    const { outbox, signIn } = this.#parts;
    if (copy === null || bytes === null || !(await outbox.keep(copy.ready, bytes))) return;
    const { vault } = signIn.state;
    outbox.keepOnly(new Set(vault === null ? [] : [vault]));
  }
}

/** Its own first line says when it was made, and that may have been yesterday. */
function nameIn(bytes: Uint8Array): string | null {
  const head = headOf(bytes);
  return head === null ? null : fileNameOf(head);
}

/** At the start: what a crash left. Without a vault in the sign-in nothing is removed: the sign-in that belongs to it may be put back. */
export function tidyVault(stores: { readonly store: ChecksumStore; readonly outbox: ChecksumStore; readonly inbox: ChecksumStore }, { vault }: SignIn['state']): void {
  stores.inbox.keepOnly(new Set());
  if (vault === null) return;
  stores.store.keepOnly(new Set([vault]));
  stores.outbox.keepOnly(new Set([vault]));
}
