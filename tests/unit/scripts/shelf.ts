/** A place for copies in memory, which a test can break. */
import type { ScriptStore } from '../../../src/local/index.ts';

export class Shelf implements ScriptStore {
  readonly files = new Map<string, Uint8Array>();
  pointed: string | null = null;
  /** So many writes still work. */
  worksFor = Number.POSITIVE_INFINITY;

  read(checksum: string): Uint8Array | null {
    return this.files.get(checksum) ?? null;
  }

  async keep(checksum: string, bytes: Uint8Array): Promise<boolean> {
    if (this.worksFor <= 0) return false;
    this.worksFor -= 1;
    this.files.set(checksum, bytes);
    return true;
  }

  async point(checksum: string | null): Promise<boolean> {
    this.pointed = checksum;
    return true;
  }

  drop(checksum: string): void {
    this.files.delete(checksum);
  }

  keepOnly(checksums: ReadonlySet<string>): void {
    for (const name of this.files.keys()) if (!checksums.has(name)) this.files.delete(name);
  }
}
