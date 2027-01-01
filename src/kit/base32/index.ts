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

/** Null: it has other letters. Bits at the end that make no whole byte are left out. */
export function fromBase32(text: string): Uint8Array | null {
  const bytes: number[] = [];
  let [bits, waiting] = [0, 0];
  for (const letter of text) {
    const value = LETTERS.indexOf(letter);
    if (value === -1) return null;
    waiting = ((waiting & 0x7f) << 5) | value;
    bits += 5;
    if (bits < 8) continue;
    bits -= 8;
    bytes.push((waiting >> bits) & 0xff);
  }
  return Uint8Array.from(bytes);
}
