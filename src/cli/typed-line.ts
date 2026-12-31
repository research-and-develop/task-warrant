/** What a person types into one question, key by key, while the terminal itself shows nothing. */
const MAX = 8_192;
const ESC = '\u{1b}';

/** `stop`: Ctrl+C or Ctrl+D. */
export type Typed = 'more' | 'done' | 'stop';

export class TypedLine {
  #characters: string[] = [];
  /** What came of a key that sends several characters, such as an arrow, from its ESC on. */
  #sequence: string | null = null;
  #hasMore = false;

  get text(): string {
    return this.#characters.join('');
  }

  /** In characters, as a person counts them. */
  get length(): number {
    return this.#characters.length;
  }

  /** Whether something came after the end of the line, as when several lines are pasted. */
  get hasMore(): boolean {
    return this.#hasMore;
  }

  /** One chunk as the terminal sends it. What follows the end of the line is dropped: it was typed before the next question. */
  push(chunk: string): Typed {
    let at = 0;
    for (const character of chunk) {
      at += character.length;
      const typed = this.#sequence === null ? this.#key(character) : this.#inSequence(this.#sequence + character);
      if (typed !== 'more') {
        this.#hasMore = !/^\n?$/.test(chunk.slice(at));
        return typed;
      }
    }
    // The key ESC alone. The keys that send more send it at once.
    if (this.#sequence === ESC) this.#sequence = null;
    return 'more';
  }

  #key(character: string): Typed {
    if (character === '\r' || character === '\n') return 'done';
    if (character === '\u{3}' || character === '\u{4}') return 'stop';
    if (character === ESC) this.#sequence = ESC;
    else if (character === '\u{7f}' || character === '\b') this.#characters.pop();
    // Ctrl+U: all of it.
    else if (character === '\u{15}') this.#characters = [];
    else if (!/\p{Cc}/u.test(character) && this.#characters.length < MAX) this.#characters.push(character);
    return 'more';
  }

  /** ESC, then `[` and everything up to a letter or `~`, or `O` and one more, or one key held with Alt. None of it is text. */
  #inSequence(sequence: string): Typed {
    const isOver = sequence.startsWith(`${ESC}[`) ? sequence.length > 2 && /[@-~]$/.test(sequence) : sequence.startsWith(`${ESC}O`) ? sequence.length > 2 : true;
    this.#sequence = isOver ? null : sequence;
    return 'more';
  }
}
