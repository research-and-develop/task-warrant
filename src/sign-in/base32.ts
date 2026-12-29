const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/** How authenticator apps take a secret, and people type a code: no letter looks like a digit here. */
export function base32(bytes: Uint8Array): string {
  let [text, bits, waiting] = ['', 0, 0];
  for (const byte of bytes) {
    waiting = ((waiting & 0x1f) << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      text += LETTERS[(waiting >> bits) & 0x1f] ?? '';
    }
  }
  return bits === 0 ? text : text + (LETTERS[(waiting << (5 - bits)) & 0x1f] ?? '');
}
