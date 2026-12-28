interface Guest {
  destroy(): void;
}

/**
 * Those who connected and have not finished proving who they are. At first
 * all are strangers together; whoever names somebody we know moves to the place
 * of that name, and leaves it at once if the key is wrong. When a place is full the one who waited longest goes, so a flood
 * pushes out itself and never somebody with another key.
 */
export class Door<G extends Guest> {
  readonly #max: number;
  readonly #strangers = new Set<G>();
  readonly #named = new Map<string, Set<G>>();

  constructor(max: number) {
    this.#max = max;
  }

  enter(guest: G): void {
    this.#add(this.#strangers, guest);
  }

  /** It named somebody we know, and is about to show the key. */
  recognise(guest: G, identity: string): void {
    this.leave(guest);
    const place = this.#named.get(identity) ?? new Set<G>();
    this.#named.set(identity, place);
    this.#add(place, guest);
  }

  leave(guest: G): void {
    this.#strangers.delete(guest);
    for (const [identity, place] of this.#named) if (place.delete(guest) && place.size === 0) this.#named.delete(identity);
  }

  #add(place: Set<G>, guest: G): void {
    const [oldest] = place;
    place.add(guest);
    if (oldest === undefined || place.size <= this.#max) return;
    // Out now, not when it has closed: many can come before that.
    place.delete(oldest);
    oldest.destroy();
  }
}
