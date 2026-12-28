/** A self-signed certificate made for one test, so that no private key ever lies in the repository. */
import { generateKeyPairSync, sign } from 'node:crypto';

const der = (tag: number, ...parts: readonly Uint8Array[]): Buffer => {
  const body = Buffer.concat(parts);
  const size = body.length < 128 ? [body.length] : body.length < 256 ? [0x81, body.length] : [0x82, body.length >> 8, body.length & 0xff];
  return Buffer.concat([Uint8Array.of(tag, ...size), body]);
};
const [SEQUENCE, SET, OID, INTEGER, BITS, UTF8, TIME, VERSION] = [0x30, 0x31, 0x06, 0x02, 0x03, 0x0c, 0x18, 0xa0];
const ECDSA_SHA256 = der(SEQUENCE, der(OID, Buffer.from('2a8648ce3d040302', 'hex')));

export function selfSigned(name: string): { readonly key: string; readonly cert: string } {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const who = der(SEQUENCE, der(SET, der(SEQUENCE, der(OID, Buffer.from('550403', 'hex')), der(UTF8, Buffer.from(name)))));
  const always = der(SEQUENCE, der(TIME, Buffer.from('20200101000000Z')), der(TIME, Buffer.from('20990101000000Z')));
  const body = der(SEQUENCE, der(VERSION, der(INTEGER, Uint8Array.of(2))), der(INTEGER, Uint8Array.of(1)), ECDSA_SHA256, who, always, who, publicKey.export({ type: 'spki', format: 'der' }));
  const whole = der(SEQUENCE, body, ECDSA_SHA256, der(BITS, Uint8Array.of(0), sign('sha256', body, privateKey)));
  return {
    key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
    cert: `-----BEGIN CERTIFICATE-----\n${whole.toString('base64').match(/.{1,64}/g)?.join('\n') ?? ''}\n-----END CERTIFICATE-----\n`,
  };
}
