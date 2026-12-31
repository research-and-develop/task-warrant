/** The two key exchanges that the server knows: https://datatracker.ietf.org/doc/draft-ietf-sshm-mlkem-hybrid-kex/ and RFC 8731. */
import { createHash, createPublicKey, diffieHellman, encapsulate, generateKeyPairSync } from 'node:crypto';

import { number, text } from './values.ts';

export const EXCHANGES = { hybrid: ['mlkem768x25519-sha256'], old: ['curve25519-sha256'] } as const;

const KEM = Buffer.from('308204b2300b0609608648016503040402038204a100', 'hex');
const KEM_BYTES = 1_184;
const CURVE = Buffer.from('302a300506032b656e032100', 'hex');

/** The server's half, and the secret as it is hashed. */
export function answer(kind: keyof typeof EXCHANGES, theirs: Buffer): { readonly ours: Buffer; readonly secret: Buffer } {
  const { publicKey, privateKey } = generateKeyPairSync('x25519');
  const half = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32);
  const curve = (point: Buffer): Buffer => diffieHellman({ privateKey, publicKey: createPublicKey({ key: Buffer.concat([CURVE, point]), format: 'der', type: 'spki' }) });
  if (kind === 'old') return { ours: half, secret: number(curve(theirs)) };
  const { sharedKey, ciphertext } = encapsulate(createPublicKey({ key: Buffer.concat([KEM, theirs.subarray(0, KEM_BYTES)]), format: 'der', type: 'spki' }));
  return { ours: Buffer.concat([ciphertext, half]), secret: text(createHash('sha256').update(sharedKey).update(curve(theirs.subarray(KEM_BYTES))).digest()) };
}
