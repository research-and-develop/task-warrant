/** One line from the other side, or why it can't be used. */
export type Line = { readonly ok: true; readonly text: string } | { readonly ok: false; readonly problem: 'too-long' | 'not-utf8' };

const LF = 0x0a;

/**
 * Bytes in, whole lines out. It splits bytes and not text, because a chunk may
 * end inside a character, and only at LF, because U+2028 may stand in JSON. A
 * line over the limit is reported once and dropped to its end, so memory stays
 * the same whatever is sent. What follows the last LF is never a line.
 */
export class LineReader {
  readonly #line: Uint8Array;
  readonly #onLine: (line: Line) => void;
  readonly #utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  #size = 0;
  #dropping = false;

  constructor(maxBytes: number, onLine: (line: Line) => void) {
    this.#line = new Uint8Array(maxBytes);
    this.#onLine = onLine;
  }

  push(chunk: Uint8Array): void {
    let start = 0;
    for (let end = chunk.indexOf(LF); end !== -1; end = chunk.indexOf(LF, start)) {
      this.#take(chunk.subarray(start, end));
      this.#finish();
      start = end + 1;
    }
    this.#take(chunk.subarray(start));
  }

  #take(bytes: Uint8Array): void {
    if (this.#dropping) return;
    if (this.#size + bytes.length > this.#line.length) {
      this.#dropping = true;
      this.#onLine({ ok: false, problem: 'too-long' });
      return;
    }
    this.#line.set(bytes, this.#size);
    this.#size += bytes.length;
  }

  #finish(): void {
    const line = this.#dropping ? null : this.#decode(this.#line.subarray(0, this.#size));
    this.#size = 0;
    this.#dropping = false;
    if (line !== null && !(line.ok && /^[ \t\r]*$/.test(line.text))) this.#onLine(line);
  }

  #decode(bytes: Uint8Array): Line {
    try {
      return { ok: true, text: this.#utf8.decode(bytes) };
    } catch {
      return { ok: false, problem: 'not-utf8' };
    }
  }
}
