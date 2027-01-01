/** Trusts scripts for whoever signed in for that. Believes nothing that the command says about them: it reads them itself. */
import type { JournalEvent, ScriptFacts } from '../core/journal/events.ts';
import type { Answers, Asked } from '../core/operator/desk.ts';
import { readScript, type Script } from '../core/scripts/script.ts';
import type { ScriptStore } from '../local/index.ts';
import { checksumOf, MAX_SCRIPTS, neededBy, prepare, type Trusted, trustedIn } from '../scripts/index.ts';
import type { Changed, Grant, SignIn } from '../sign-in/index.ts';
import { placesIn } from '../vault/index.ts';
import type { DeskParts } from './desk.ts';
import { missingIn, openFor } from './offer.ts';

export interface ScriptDeskParts {
  readonly signIn: SignIn;
  readonly store: ScriptStore;
  now(): number;
  /** False: it could not be written down. */
  record(event: JournalEvent): boolean;
  /** Secrets that one of these wants and no server has. */
  missing(scripts: readonly Script[]): readonly string[];
  /** The agents that can run one of these now. */
  openFor(names: readonly string[]): readonly string[];
  /** Ends every job that runs one of these. */
  stop(names: readonly string[]): void;
}

/** For one sign-in. Each is up to 100 KiB, and they wait in memory. */
const MOST_AT_ONCE = 50;

/** One for each sign-in, because what was handed in counts only with it. */
export class ScriptDesk {
  readonly #parts: ScriptDeskParts;
  readonly #grant: Grant;
  readonly #taken = new Map<string, Script>();

  constructor(parts: ScriptDeskParts, grant: Grant) {
    this.#parts = parts;
    this.#grant = grant;
  }

  /** `was`: what it was compared with. If another one counts, somebody read the wrong changes. */
  take({ was, text, files, anew }: Asked['script']): Answers['script'] {
    const all = this.#all();
    if (all === null) return { status: 'over' };
    // Or trusting one script would silently take trust away from all others.
    if (this.#isDamaged() && !anew) return { status: 'list_damaged' };
    const read = readScript({ text, files });
    if (!read.ok) return { status: 'bad_script' };
    const { name } = read.script.header;
    if (this.#taken.has(name) || (all.find((one) => one.name === name)?.checksum ?? null) !== was) return { status: 'other_version' };
    const isNew = was === null ? 1 : 0;
    if (this.#taken.size >= MOST_AT_ONCE || all.length + this.#added(all) + isNew > MAX_SCRIPTS) return { status: 'too_many' };
    this.#taken.set(name, read.script);
    return { status: 'taken' };
  }

  async trust(): Promise<Answers['trust']> {
    const all = this.#all();
    if (all === null) return { status: 'over' };
    const added = [...this.#taken.values()];
    if (added.length === 0) return { status: 'nothing' };
    // Asked now, because the sign-in is used up by the change.
    const missing = this.#parts.missing(added);
    const entries = added.map((script) => ({ name: script.header.name, checksum: checksumOf(script), since: this.#parts.now() }));
    const status = await this.#change('trusted', entries, [...all.filter(({ name }) => !this.#taken.has(name)), ...entries], added);
    return status === 'done' ? { status, open_for: this.#parts.openFor(entries.map(({ name }) => name)), missing } : { status };
  }

  async untrust({ names }: Asked['untrust']): Promise<Answers['untrust']> {
    const all = this.#all();
    if (all === null) return { status: 'over' };
    const gone = all.filter(({ name }) => names.includes(name));
    if (gone.length === 0 || gone.length !== new Set(names).size) return { status: 'unknown' };
    const status = await this.#change('untrusted', gone, all.filter((one) => !gone.includes(one)), []);
    // From here on none can start, so none is missed.
    if (status === 'done') this.#parts.stop(names);
    return { status };
  }

  /** The copies and the list first, then the seal, which makes them count. Only then the old ones go, and it is told where the list is. */
  async #change(what: 'trusted' | 'untrusted', about: readonly Trusted[], all: readonly Trusted[], added: readonly Script[]): Promise<Changed> {
    const { signIn, store, record } = this.#parts;
    const prepared = await prepare(store, all, added);
    if (prepared === null) return 'not_saved';
    const scripts: readonly ScriptFacts[] = about.map(({ name, checksum }) => ({ name, checksum }));
    const changed = await signIn.trust(this.#grant, prepared.checksum, () => record({ type: 'scripts-changed', what, scripts }));
    if (changed === 'not_saved') record({ type: 'scripts-changed', what: 'not-saved', scripts });
    if (changed !== 'done') return changed;
    // At once: nobody else can have signed in yet, so there are no new copies of theirs.
    store.keepOnly(prepared.needed);
    await store.point(prepared.checksum);
    return changed;
  }

  /** Null: nobody is signed in any more. A list that was damaged counts as empty, so nothing in it is trusted. */
  #all(): readonly Trusted[] | null {
    const content = this.#parts.signIn.contentFor(this.#grant);
    if (content === null) return null;
    return content.scripts === null ? [] : (trustedIn(this.#parts.store, content.scripts) ?? []);
  }

  #isDamaged(): boolean {
    const listed = this.#parts.signIn.contentFor(this.#grant)?.scripts ?? null;
    return listed !== null && trustedIn(this.#parts.store, listed) === null;
  }

  #added(all: readonly Trusted[]): number {
    return [...this.#taken.keys()].filter((name) => !all.some((one) => one.name === name)).length;
  }
}

export const scriptDeskFor = ({ signIn, scripts: store, environment, keeper }: DeskParts, grant: Grant): ScriptDesk => {
  const { operator } = environment;
  return new ScriptDesk({
    ...{ signIn, store, now: () => operator.now(), record: (event) => operator.record(event) },
    missing(scripts) {
      const book = keeper.read(signIn.contentFor(grant)?.vault ?? null);
      return typeof book === 'string' ? [] : missingIn(scripts, placesIn(book.servers));
    },
    openFor: (names) => openFor(operator.warrants(), environment.scripts(), names),
    stop: (names) => void operator.stopScripts(names),
  }, grant);
};

/** At the start: what a crash left half done. A sign-in that was made anew, or put back, trusts what is in it and nothing else. */
export async function tidy(store: ScriptStore, { is, scripts }: SignIn['state']): Promise<void> {
  if (is === 'damaged') return;
  if (store.pointed !== scripts) await store.point(scripts);
  const all = scripts === null ? [] : trustedIn(store, scripts);
  // Damaged: whoever looks for the reason should find everything.
  if (all === null) return;
  store.keepOnly(scripts === null ? new Set() : neededBy(scripts, all));
}
