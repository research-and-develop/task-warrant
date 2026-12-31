/** Scripts in a repository beside those that are trusted: what is new, what has changed, and what is wrong. */
import type { Problem, Script } from '../core/scripts/script.ts';
import { findFolder, scriptStore } from '../local/index.ts';
import { checksumOf, copyOf, type Trusted, trustedIn } from '../scripts/index.ts';
import type { Found } from '../script-files/index.ts';

export interface Reviewed {
  readonly place: string;
  readonly modified: Date;
  readonly script: Script;
  readonly checksum: string;
  /** `unreadable`: it is trusted, but our copy is gone or was changed. So it has to be read again. */
  readonly state: 'new' | 'changed' | 'trusted' | 'unreadable';
  readonly was: Trusted | null;
  /** What it was. Null: there is nothing to compare with. */
  readonly before: Script | null;
}

export interface Wrong {
  readonly place: string;
  readonly problems: readonly Problem[];
}

/** Those that are trusted, with their copies, or null when the list itself is damaged. Without a sign-in this is what the folder says, and nothing proves it. */
export function trustedNow(data: string | undefined): readonly { readonly entry: Trusted; readonly script: Script | null }[] | null {
  const folder = findFolder(data);
  const store = folder === null ? null : scriptStore(folder);
  const listed = store?.pointed ?? null;
  if (store === null || listed === null) return [];
  return trustedIn(store, listed)?.map((entry) => ({ entry, script: copyOf(store, entry.checksum) })) ?? null;
}

export function reviewed(found: readonly Found[], data: string | undefined): { readonly good: readonly Reviewed[]; readonly wrong: readonly Wrong[]; readonly isListDamaged: boolean } {
  const known = trustedNow(data);
  const trusted = known ?? [];
  const names = Map.groupBy(found.flatMap(({ read }) => (read.ok ? [read.script.header.name] : [])), (name) => name);
  const [good, wrong]: [Reviewed[], Wrong[]] = [[], []];
  for (const { place, modified, read } of found) {
    if (!read.ok) wrong.push({ place, problems: read.problems });
    else if ((names.get(read.script.header.name)?.length ?? 0) > 1) wrong.push({ place, problems: [{ path: null, line: 2, expected: 'a name that no other script here has' }] });
    else {
      const { script } = read;
      const it = trusted.find(({ entry }) => entry.name === script.header.name);
      const checksum = checksumOf(script);
      const state = it === undefined ? 'new' : it.script === null ? 'unreadable' : it.entry.checksum === checksum ? 'trusted' : 'changed';
      good.push({ place, modified, script, checksum, state, was: it?.entry ?? null, before: it?.script ?? null });
    }
  }
  return { good, wrong, isListDamaged: known === null };
}
