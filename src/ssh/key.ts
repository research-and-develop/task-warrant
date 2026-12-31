/** The key that TaskWarrant makes for one server. P-384, as OpenSSH does since 10.7: https://www.openwall.com/lists/oss-security/2026/12/28/5 */
import { createPrivateKey, createPublicKey, generateKeyPairSync, type KeyObject, sign } from 'node:crypto';

import type { LoginKey } from '../core/servers/login.ts';
import { positive, string } from './bytes.ts';

const KIND = 'ecdsa-sha2-nistp384';
const CURVE = 'nistp384';
const NUMBER_BYTES = 48;

/** The private half, to be kept in the vault: PKCS #8 in Base64. */
export const newKey = (): string => generateKeyPairSync('ec', { namedCurve: 'P-384' }).privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64');

/** Null: it isn't one of ours. */
export function keyOf(kept: string): LoginKey | null {
  let key: KeyObject;
  try {
    key = createPrivateKey({ key: Buffer.from(kept, 'base64'), format: 'der', type: 'pkcs8' });
  } catch {
    return null;
  }
  if (key.asymmetricKeyType !== 'ec' || key.asymmetricKeyDetails?.namedCurve !== 'secp384r1') return null;
  const { x = '', y = '' } = createPublicKey(key).export({ format: 'jwk' });
  const point = Buffer.concat([Buffer.from([4]), Buffer.from(x, 'base64url'), Buffer.from(y, 'base64url')]);
  return {
    kind: KIND,
    blob: Buffer.concat([string(KIND), string(CURVE), string(point)]),
    sign(data) {
      const both = sign('sha384', data, { key, dsaEncoding: 'ieee-p1363' });
      return Buffer.concat([string(KIND), string(Buffer.concat([positive(both.subarray(0, NUMBER_BYTES)), positive(both.subarray(NUMBER_BYTES))]))]);
    },
  };
}

/** The line for the server. */
export const lineOf = ({ kind, blob }: LoginKey): string => `${kind} ${Buffer.from(blob).toString('base64')} taskwarrant`;
