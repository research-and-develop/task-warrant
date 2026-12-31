/** Values as SSH writes them. Apart from the product's own, so that a mistake there is noticed. */

export const uint32 = (value: number): Buffer => {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32BE(value);
  return bytes;
};
export const text = (value: string | Uint8Array): Buffer => {
  const bytes = Buffer.from(value);
  return Buffer.concat([uint32(bytes.length), bytes]);
};
export const flag = (value: boolean): Buffer => Buffer.from([value ? 1 : 0]);

/** A positive number without zeros in front, and with one where it would be read as negative. */
export function number(bytes: Uint8Array): Buffer {
  let at = 0;
  while (at < bytes.length && bytes[at] === 0) at++;
  const rest = Buffer.from(bytes.subarray(at));
  return text((rest[0] ?? 0) > 127 ? Buffer.concat([Buffer.from([0]), rest]) : rest);
}

export class Reader {
  readonly #bytes: Buffer;
  #at: number;

  constructor(bytes: Buffer, at = 0) {
    this.#bytes = bytes;
    this.#at = at;
  }

  uint32(): number {
    this.#at += 4;
    return this.#bytes.readUInt32BE(this.#at - 4);
  }

  flag(): boolean {
    this.#at += 1;
    return this.#bytes.readUInt8(this.#at - 1) !== 0;
  }

  bytes(): Buffer {
    const length = this.uint32();
    if (this.#at + length > this.#bytes.length) throw new Error('shorter than it says');
    this.#at += length;
    return this.#bytes.subarray(this.#at - length, this.#at);
  }

  text(): string {
    return this.bytes().toString('utf8');
  }
}
