/** One after the other: a second one at the same time could use the same code, or write an old state over a new one. */
export class Turns {
  #turn: Promise<unknown> = Promise.resolve();

  take<T>(run: () => Promise<T>): Promise<T> {
    const mine = this.#turn.then(run);
    this.#turn = mine.catch(() => {});
    return mine;
  }
}
