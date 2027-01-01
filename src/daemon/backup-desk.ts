/** Switches the backup on and off, and brings everything back from one. For whoever signed in to change servers. */
import { randomBytes } from 'node:crypto';

import type { AskedBackup, BackupAnswer } from '../core/backup/asked.ts';
import type { ChecksumStore } from '../local/index.ts';
import type { Grant, SignIn } from '../sign-in/index.ts';
import { type BackupSetting, differencesOf, MAX_FOLDER, newRecoveryKey, openCopy, readRecoveryKey, recoveryText, type VaultBook, type VaultContent } from '../vault/index.ts';
import type { DeskParts } from './desk.ts';
import type { VaultKeeper } from './vault-keeper.ts';

export interface BackupDeskParts {
  readonly keeper: VaultKeeper;
  /** Where the command puts the file that it was given: the service itself opens nothing elsewhere. */
  readonly inbox: Pick<ChecksumStore, 'read'>;
  readonly signIn: Pick<SignIn, 'whenLocked'>;
  /** Ends the session and its jobs. */
  lock(): void;
}

type Answer = BackupAnswer | { readonly status: 'over' | 'not_recorded' | 'not_saved' };

const [ID_BYTES, FOLDER] = [4, /^[^\u0000-\u001f\u007f]+$/];
const base64 = (key: Uint8Array): string => Buffer.from(key).toString('base64');
/** With an id of its own, so it leaves the copies of any other vault alone. */
const beginning = (key: Uint8Array, folder: string): BackupSetting => ({ key: base64(key), folder, id: randomBytes(ID_BYTES).toString('hex'), number: 0 });
const isFolder = (text: string): boolean => text.length <= MAX_FOLDER && FOLDER.test(text);

/** One for each sign-in. */
export class BackupDesk {
  readonly #parts: BackupDeskParts;
  readonly #grant: Grant;
  readonly #forgetAtLock: () => void;
  /** Shown, and not yet given back. */
  #newKey: Uint8Array | null = null;
  #seen: { readonly servers: VaultContent; readonly key: Uint8Array } | null = null;

  constructor(parts: BackupDeskParts, grant: Grant) {
    this.#parts = parts;
    this.#grant = grant;
    this.#forgetAtLock = parts.signIn.whenLocked(() => {
      this.close();
    });
  }

  /** The connection is gone, or everything was locked. */
  close(): void {
    this.#forgetAtLock();
    this.#newKey = null;
    this.#seen = null;
  }

  async ask(asked: AskedBackup): Promise<Answer> {
    const { keeper } = this.#parts;
    const mark = keeper.markFor(this.#grant);
    if (mark === undefined) return { status: 'over' };
    const book = keeper.read(mark);
    if (asked.do === 'look') return this.#look(asked, book);
    if (asked.do === 'restore') return this.#restore(asked.folder, book);
    if (typeof book === 'string') return { status: book };
    switch (asked.do) {
      case 'state':
        return { status: 'state', copy: mark === null ? null : await keeper.copyOf(book, mark) };
      case 'new_key':
        this.#newKey = newRecoveryKey();
        return { status: 'key', key: recoveryText(this.#newKey) };
      case 'on': {
        if (!isFolder(asked.folder)) return { status: 'bad_folder' };
        const backup = asked.key === null ? (book.backup === null ? null : { ...book.backup, folder: asked.folder }) : this.#withNewKey(asked.key, asked.folder);
        if (backup === null) return { status: asked.key === null ? 'nothing' : 'bad_key' };
        return keeper.keep(this.#grant, { ...book, backup }, mark, { type: 'backup-changed', what: 'on' });
      }
      case 'off':
        return book.backup === null ? { status: 'nothing' } : keeper.keep(this.#grant, { ...book, backup: null }, mark, { type: 'backup-changed', what: 'off' });
    }
  }

  /** Only the one that was shown: somebody who can give it back has kept it. */
  #withNewKey(text: string, folder: string): BackupSetting | null {
    const key = readRecoveryKey(text);
    return key !== null && this.#newKey !== null && Buffer.from(key).equals(this.#newKey) ? beginning(key, folder) : null;
  }

  #look({ file, key: text }: Extract<AskedBackup, { readonly do: 'look' }>, book: VaultBook | 'vault_damaged' | 'vault_newer'): Answer {
    this.#seen = null;
    if (book === 'vault_newer') return { status: book };
    const key = readRecoveryKey(text);
    if (key === null) return { status: 'bad_key' };
    const bytes = this.#parts.inbox.read(file);
    const copy = bytes === null ? 'no_backup' : openCopy(bytes, key);
    if (typeof copy === 'string') return { status: copy };
    const { head: { number, made, computer }, servers } = copy;
    this.#seen = { servers, key };
    const [now, isDamaged] = book === 'vault_damaged' ? [{ servers: [], backup: null }, true] : [book, false];
    return { status: 'copy', number, made, computer, is_damaged: isDamaged, has_backup: now.backup !== null, ...differencesOf(now.servers, servers) };
  }

  /** Everything at once. The session ends right before it counts, so nothing works with half of each. */
  #restore(folder: string, book: VaultBook | 'vault_damaged' | 'vault_newer'): Answer | Promise<Answer> {
    const { keeper, lock } = this.#parts;
    const [seen, mark] = [this.#seen, keeper.markFor(this.#grant)];
    if (seen === null || mark === undefined) return { status: 'nothing' };
    if (book === 'vault_newer') return { status: book };
    if (!isFolder(folder)) return { status: 'bad_folder' };
    const [before, from] = book === 'vault_damaged' ? [null, null] : [book.backup, mark];
    return keeper.keep(this.#grant, { servers: seen.servers, backup: before ?? beginning(seen.key, folder) }, from, { type: 'backup-changed', what: 'restored' }, lock);
  }
}

export const backupDeskFor = ({ keeper, inbox, environment, signIn }: DeskParts, grant: Grant): BackupDesk => new BackupDesk({
  ...{ keeper, inbox, signIn },
  lock: () => void environment.operator.lock(),
}, grant);
