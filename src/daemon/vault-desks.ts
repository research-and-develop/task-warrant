import type { Answers, Asked } from '../core/operator/desk.ts';
import type { Grant } from '../sign-in/index.ts';
import { type BackupDesk, backupDeskFor } from './backup-desk.ts';
import type { DeskParts } from './desk.ts';
import { type ServerDesk, serverDeskFor } from './server-desk.ts';

const OVER = { status: 'over' } as const;

/** What one connection can do with the vault: both only after a sign-in for servers, and both end together. */
export class VaultDesks {
  readonly #parts: DeskParts;
  #now: { readonly server: ServerDesk; readonly backup: BackupDesk } | null = null;

  constructor(parts: DeskParts) {
    this.#parts = parts;
  }

  /** Whatever was there before is over. */
  enter(grant: Grant): void {
    this.close();
    if (grant.purpose === 'servers') this.#now = { server: serverDeskFor(this.#parts, grant), backup: backupDeskFor(this.#parts, grant) };
  }

  close(): void {
    this.#now?.server.close();
    this.#now?.backup.close();
    this.#now = null;
  }

  async server(input: Asked['server']): Promise<Answers['server']> {
    return this.#now?.server.ask(input) ?? OVER;
  }

  async backup(input: Asked['backup']): Promise<Answers['backup']> {
    return this.#now?.backup.ask(input) ?? OVER;
  }
}
