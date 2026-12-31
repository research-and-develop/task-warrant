/** Messages in packets, first open and then with AES-256-GCM. */
import { createCipheriv, createDecipheriv } from 'node:crypto';

import { uint32 } from './values.ts';

const TAG = 16;

/** One direction. */
export class Seal {
  readonly #key: Buffer;
  readonly #nonce: Buffer;

  constructor(key: Buffer, nonce: Buffer) {
    this.#key = key;
    this.#nonce = Buffer.from(nonce.subarray(0, 12));
  }

  close(length: Buffer, body: Buffer): Buffer {
    const cipher = createCipheriv('aes-256-gcm', this.#key, this.#next()).setAAD(length);
    return Buffer.concat([cipher.update(body), cipher.final(), cipher.getAuthTag()]);
  }

  open(length: Buffer, body: Buffer): Buffer {
    const decipher = createDecipheriv('aes-256-gcm', this.#key, this.#next()).setAAD(length).setAuthTag(body.subarray(-TAG));
    return Buffer.concat([decipher.update(body.subarray(0, -TAG)), decipher.final()]);
  }

  #next(): Buffer {
    const now = Buffer.from(this.#nonce);
    this.#nonce.writeBigUInt64BE(BigInt.asUintN(64, this.#nonce.readBigUInt64BE(4) + 1n), 4);
    return now;
  }
}

export function packet(message: Buffer, seal: Seal | null): Buffer {
  const block = seal === null ? 8 : 16;
  const before = seal === null ? 5 : 1;
  const padding = block - ((before + message.length) % block) + (block - ((before + message.length) % block) < 4 ? block : 0);
  const body = Buffer.concat([Buffer.from([padding]), message, Buffer.alloc(padding)]);
  const length = uint32(body.length);
  return Buffer.concat([length, seal === null ? body : seal.close(length, body)]);
}

/** The first message and what comes after it, or null when it isn't whole yet. */
export function firstOf(waiting: Buffer, seal: Seal | null): { readonly message: Buffer; readonly rest: Buffer } | null {
  if (waiting.length < 4) return null;
  const length = waiting.readUInt32BE(0);
  if (length > 256 * 1024) throw new Error('not a packet');
  const end = 4 + length + (seal === null ? 0 : TAG);
  if (waiting.length < end) return null;
  const inside = waiting.subarray(4, end);
  const body = seal === null ? inside : seal.open(waiting.subarray(0, 4), inside);
  return { message: body.subarray(1, body.length - body.readUInt8(0)), rest: waiting.subarray(end) };
}
