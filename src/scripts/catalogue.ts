/** The trusted scripts as the service needs them: always those of the list that counts now. */
import type { Script } from '../core/scripts/script.ts';
import type { TrustedScript } from '../core/scripts/trusted.ts';
import { type Bytes, copyOf, trustedIn } from './library.ts';

export class Catalogue {
  readonly #bytes: Pick<Bytes, 'read'>;
  readonly #listed: () => string | null;
  /** Of which list `#scripts` are. Undefined: something of it could not be read. */
  #of: string | null | undefined = null;
  #scripts: readonly TrustedScript[] = [];

  /** `listed`: the checksum of the list that counts, or null when there is none. */
  constructor(bytes: Pick<Bytes, 'read'>, listed: () => string | null) {
    this.#bytes = bytes;
    this.#listed = listed;
  }

  /**
   * In the order of their names. One whose copy is damaged is left out, and all are when the list is.
   * What is missing is looked for again each time: another program may only have held the file.
   */
  scripts(): readonly TrustedScript[] {
    const listed = this.#listed();
    if (listed === this.#of) return this.#scripts;
    const known = new Map(this.#scripts.map((script) => [script.checksum, script]));
    const all = listed === null ? [] : trustedIn(this.#bytes, listed);
    this.#scripts = (all ?? []).flatMap(({ name, checksum }): TrustedScript[] => {
      const header = known.get(checksum)?.header ?? this.copy(checksum)?.header;
      return header === undefined || header.name !== name ? [] : [{ header, checksum }];
    });
    this.#of = all?.length === this.#scripts.length ? listed : undefined;
    return this.#scripts;
  }

  /** Read and compared again each time. Null: it isn't what was trusted any more. */
  copy(checksum: string): Script | null {
    return copyOf(this.#bytes, checksum);
  }
}
