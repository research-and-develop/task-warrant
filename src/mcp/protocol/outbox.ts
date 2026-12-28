export interface OutboxParts {
  /** Resolves when the bytes are out. Is never called again before that. */
  readonly write: (bytes: Uint8Array) => Promise<void>;
  /** How much may wait for a reader who doesn't read. */
  readonly maxWaitingBytes: number;
  /** Once: a write failed, or too much is waiting. Nothing is sent after that. */
  readonly onGone: () => void;
}

const utf8 = new TextEncoder();

/** Sends lines in order without ever making the sender wait, so a reader who stopped can't hold anything up. */
export class Outbox {
  readonly #parts: OutboxParts;
  #next: Uint8Array[] = [];
  #waitingBytes = 0;
  #gone = false;
  #writing: Promise<void> | null = null;

  constructor(parts: OutboxParts) {
    this.#parts = parts;
  }

  send(line: string): void {
    if (this.#gone) return;
    const bytes = utf8.encode(`${line}\n`);
    this.#waitingBytes += bytes.length;
    if (this.#waitingBytes > this.#parts.maxWaitingBytes) {
      this.#lose();
      return;
    }
    this.#next.push(bytes);
    this.#writing ??= this.#writeAll();
  }

  /** Resolves when no write is under way. With a reader who stopped, that may be never. */
  idle(): Promise<void> {
    return this.#writing ?? Promise.resolve();
  }

  async #writeAll(): Promise<void> {
    try {
      while (this.#next.length > 0) {
        const bytes = joined(this.#next);
        this.#next = [];
        await this.#parts.write(bytes);
        this.#waitingBytes -= bytes.length;
      }
    } catch {
      this.#lose();
    }
    this.#writing = null;
  }

  #lose(): void {
    if (this.#gone) return;
    this.#gone = true;
    this.#next = [];
    this.#parts.onGone();
  }
}

function joined(parts: readonly Uint8Array[]): Uint8Array {
  const all = new Uint8Array(parts.reduce((size, part) => size + part.length, 0));
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}
