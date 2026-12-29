/**
 * The check of a passkey (WebAuthn, level 2), over the bytes that a browser sent.
 * The signature is Node's work; here are the comparisons around it, and leaving
 * one out would let an answer for something else count.
 */
import { createHash, createPublicKey, type KeyObject, verify } from 'node:crypto';

import { parseJson } from '../kit/json/index.ts';
import { integer, object, record, string, type TypeOf } from '../kit/schema/index.ts';

/** The name that a browser binds a passkey to. It has no port: that is in the address, which is compared too. */
const HOST = 'localhost';

const base64url = (maxLength: number) => string({ maxLength, pattern: '^[A-Za-z0-9_-]+$', description: 'base64url' });
/** Up to 1023 bytes, says the standard. */
export const passkeyId = base64url(1_364);

/** What the page sends when a passkey was used. */
export const usedSchema = object({ id: passkeyId, client: base64url(4_096), authenticator: base64url(2_048), signature: base64url(1_400) });
export type Used = TypeOf<typeof usedSchema>;

/** What it sends when one was made. The key is as `getPublicKey()` gives it. */
export const madeSchema = object({ id: passkeyId, key: base64url(1_400), algorithm: integer({ min: -65_535, max: 65_535 }), client: base64url(4_096), authenticator: base64url(4_096) });
export type Made = TypeOf<typeof madeSchema>;

/** What this service asked for, and nobody else. */
export interface Expected {
  /** As base64url. */
  readonly challenge: string;
  /** The address of the page with its port. */
  readonly origin: string;
}

export type Algorithm = 'ES256' | 'Ed25519' | 'RS256';

export interface PublicKey {
  readonly id: string;
  readonly algorithm: Algorithm;
  /** SPKI, as base64. */
  readonly key: string;
}

/** By their numbers in COSE, the best first. The last is for older Windows Hello. */
export const ALGORITHMS: Readonly<Record<string, Algorithm>> = { '-8': 'Ed25519', '-7': 'ES256', '-257': 'RS256' };

const FLAGS_AT = 32;
const ID_LENGTH_AT = 53;
const ID_AT = 55;
/** Somebody was there, and showed a finger, a face or a PIN. */
const PRESENT_AND_VERIFIED = 0b101;
/** "Has a copy" without "may have copies" is something that no passkey can say. */
const MAY_HAVE_COPIES = 0b1000;
const HAS_COPY = 0b1_0000;
const HAS_KEY = 0b100_0000;

const bytesOf = (text: string): Buffer => Buffer.from(text, 'base64url');

/** Whether this is an answer to our question, on our page, by the holder of this key. */
export function isUsedBy({ id, algorithm, key }: PublicKey, used: Used, expected: Expected): boolean {
  const authenticator = bytesOf(used.authenticator);
  if (used.id !== id || !isForUs('webauthn.get', used.client, authenticator, expected)) return false;
  const publicKey = keyOf(key, 'base64', algorithm);
  if (publicKey === null) return false;
  const signed = Buffer.concat([authenticator, createHash('sha256').update(bytesOf(used.client)).digest()]);
  try {
    return verify(algorithm === 'Ed25519' ? null : 'sha256', signed, publicKey, bytesOf(used.signature));
  } catch {
    return false;
  }
}

/** The key of a passkey that was just made, or null. That its holder can use it is only proven by `isUsedBy`. */
export function keyMade(made: Made, expected: Expected): PublicKey | null {
  const authenticator = bytesOf(made.authenticator);
  const algorithm = ALGORITHMS[String(made.algorithm)];
  if (algorithm === undefined || !isForUs('webauthn.create', made.client, authenticator, expected)) return null;
  const id = bytesOf(made.id);
  const isItsId = ((authenticator[FLAGS_AT] ?? 0) & HAS_KEY) !== 0 && authenticator.length >= ID_AT && authenticator.readUInt16BE(ID_LENGTH_AT) === id.length && authenticator.subarray(ID_AT, ID_AT + id.length).equals(id);
  const publicKey = isItsId ? keyOf(made.key, 'base64url', algorithm) : null;
  return publicKey === null ? null : { id: made.id, algorithm, key: publicKey.export({ format: 'der', type: 'spki' }).toString('base64') };
}

function isForUs(type: 'webauthn.get' | 'webauthn.create', client: string, authenticator: Buffer, { challenge, origin }: Expected): boolean {
  const said = record().parse(textOf(client));
  // Fields that aren't known here are left alone: the standard says that more may come, and Chrome adds one to see who minds.
  if (!said.ok || said.value['type'] !== type || said.value['challenge'] !== challenge || said.value['origin'] !== origin) return false;
  // Left out means false. Inside another page there would be `true`, and older browsers name that page.
  if ((said.value['crossOrigin'] ?? false) !== false || said.value['topOrigin'] !== undefined) return false;
  if (authenticator.length < FLAGS_AT + 5 || !authenticator.subarray(0, FLAGS_AT).equals(createHash('sha256').update(HOST).digest())) return false;
  const flags = authenticator[FLAGS_AT] ?? 0;
  if ((flags & HAS_COPY) !== 0 && (flags & MAY_HAVE_COPIES) === 0) return false;
  return (flags & PRESENT_AND_VERIFIED) === PRESENT_AND_VERIFIED;
}

function textOf(client: string): unknown {
  const json = parseJson(bytesOf(client).toString('utf8'), { maxLength: 4_096, maxDepth: 4 });
  return json.ok ? json.value : null;
}

/** Null unless it is a key of exactly that kind and of a usual size. */
function keyOf(text: string, encoding: 'base64' | 'base64url', algorithm: Algorithm): KeyObject | null {
  try {
    const key = createPublicKey({ key: Buffer.from(text, encoding), format: 'der', type: 'spki' });
    const { asymmetricKeyType: type, asymmetricKeyDetails: { namedCurve, modulusLength = 0 } = {} } = key;
    const fits = { ES256: type === 'ec' && namedCurve === 'prime256v1', Ed25519: type === 'ed25519', RS256: type === 'rsa' && modulusLength >= 2_048 && modulusLength <= 4_096 };
    return fits[algorithm] ? key : null;
  } catch {
    return null;
  }
}
