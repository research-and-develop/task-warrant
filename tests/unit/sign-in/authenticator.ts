/** A passkey in software. It answers as a browser would, and a test can make it answer wrongly. */
import { constants, createHash, generateKeyPairSync, type KeyObject, randomBytes, sign } from 'node:crypto';

export type Kind = 'ES256' | 'Ed25519' | 'RS256';
export const ORIGIN = 'http://localhost:27613';
const COSE = { ES256: -7, Ed25519: -8, RS256: -257 };

const b64 = (bytes: Uint8Array): string => Buffer.from(bytes).toString('base64url');
const sha256 = (bytes: Uint8Array | string): Buffer => createHash('sha256').update(bytes).digest();

export interface Twist {
  /** Over the usual fields, or instead of all of them as text. */
  readonly client?: object | string;
  readonly host?: string;
  readonly flags?: number;
  /** After the signature was made. */
  readonly signature?: Uint8Array;
}

const pairs = {
  ES256: () => generateKeyPairSync('ec', { namedCurve: 'P-256' }),
  Ed25519: () => generateKeyPairSync('ed25519'),
  RS256: () => generateKeyPairSync('rsa', { modulusLength: 2048 }),
};

export class Authenticator {
  readonly kind: Kind;
  readonly id: string;
  readonly #keys: { readonly publicKey: KeyObject; readonly privateKey: KeyObject };

  constructor(kind: Kind = 'ES256', id = b64(randomBytes(16)), keys = pairs[kind]()) {
    this.kind = kind;
    this.id = id;
    this.#keys = keys;
  }

  get spki(): Buffer {
    return this.#keys.publicKey.export({ format: 'der', type: 'spki' });
  }

  /** As the file keeps it. */
  get stored() {
    return { id: this.id, algorithm: this.kind, key: this.spki.toString('base64') };
  }

  use(challenge: string, { client = {}, host = 'localhost', flags = 0b101, signature }: Twist = {}, origin = ORIGIN) {
    const said = this.#client('webauthn.get', challenge, origin, client);
    const authenticator = Buffer.concat([sha256(host), Buffer.from([flags]), Buffer.alloc(4)]);
    return { id: this.id, client: b64(said), authenticator: b64(authenticator), signature: b64(signature ?? this.sign(Buffer.concat([authenticator, sha256(said)]))) };
  }

  make(challenge: string, { client = {}, host = 'localhost', flags = 0b100_0101 }: Twist = {}, origin = ORIGIN) {
    const id = Buffer.from(this.id, 'base64url');
    const length = Buffer.alloc(2);
    length.writeUInt16BE(id.length);
    // The key itself follows here in a format of its own, which the service doesn't read.
    const authenticator = Buffer.concat([sha256(host), Buffer.from([flags]), Buffer.alloc(4), Buffer.alloc(16), length, id, Buffer.alloc(77)]);
    return { id: this.id, key: b64(this.spki), algorithm: COSE[this.kind], client: b64(this.#client('webauthn.create', challenge, origin, client)), authenticator: b64(authenticator) };
  }

  sign(bytes: Uint8Array): Buffer {
    return sign(this.kind === 'Ed25519' ? null : 'sha256', bytes, this.kind === 'RS256' ? { key: this.#keys.privateKey, padding: constants.RSA_PKCS1_PADDING } : this.#keys.privateKey);
  }

  #client(type: string, challenge: string, origin: string, twist: object | string): Buffer {
    return Buffer.from(typeof twist === 'string' ? twist : JSON.stringify({ type, challenge, origin, crossOrigin: false, ...twist }));
  }
}
