import { LineReader, Outbox } from '../wire/index.ts';
import { MAX_LINE_BYTES, MAX_UNREAD_BYTES, readLine } from './format.ts';

/** Port: a connection where the other side has proven who it is. */
export interface Bytes {
  write(bytes: Uint8Array): Promise<void>;
  close(): void;
}

/** What the owner of a connection tells us about it. */
export interface BytesEvents {
  bytes(chunk: Uint8Array): void;
  closed(): void;
}

/**
 * Lines over a connection. Our own programs never send a line that isn't strict
 * JSON, so whoever does is cut off, and so is whoever leaves too much unread.
 */
export class Lines {
  readonly #bytes: Bytes;
  readonly #reader: LineReader;
  readonly #outbox: Outbox;
  #isClosed = false;

  constructor(bytes: Bytes, onValue: (value: unknown) => void) {
    this.#bytes = bytes;
    this.#outbox = new Outbox({
      write: (chunk) => bytes.write(chunk),
      maxWaitingBytes: MAX_UNREAD_BYTES,
      onGone: () => {
        this.close();
      },
    });
    this.#reader = new LineReader(MAX_LINE_BYTES, (line) => {
      if (this.#isClosed) return;
      const value = line.ok ? readLine(line.text) : undefined;
      if (value === undefined) this.close();
      else onValue(value);
    });
  }

  push(chunk: Uint8Array): void {
    if (!this.#isClosed) this.#reader.push(chunk);
  }

  send(value: object): void {
    if (!this.#isClosed) this.#outbox.send(JSON.stringify(value));
  }

  /** What was sent before still goes out, if the other side reads it. */
  close(): void {
    if (this.#isClosed) return;
    this.#isClosed = true;
    this.#bytes.close();
  }
}
