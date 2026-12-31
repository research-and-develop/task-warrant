/** The bytes of a text as UTF-8. */
export function utf8(text: string): readonly number[] {
  const bytes: number[] = [];
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (code < 0x80) bytes.push(code);
    else if (code < 0x800) bytes.push(0xc0 | (code >> 6), 0x80 | (code & 63));
    else if (code < 0x1_0000) bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63));
    else bytes.push(0xf0 | (code >> 18), 0x80 | ((code >> 12) & 63), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63));
  }
  return bytes;
}

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** How it looks when it stands there alone, with what fills it up at the end. */
export function inBase64(text: string): string {
  const own = utf8(text);
  let letters = '';
  for (let bit = 0; bit < own.length * 8; bit += 6) {
    const two = ((own[bit >> 3] ?? 0) << 8) | (own[(bit >> 3) + 1] ?? 0);
    letters += LETTERS[(two >> (10 - (bit & 7))) & 63] ?? '';
  }
  return letters.padEnd(Math.ceil(own.length / 3) * 4, '=');
}

/**
 * How it looks inside something longer that is in Base64, such as "user:password".
 * That depends on how many bytes stand before it, so there are three. Only the letters that nothing
 * around it can change.
 */
export function insideBase64(text: string): readonly string[] {
  const own = utf8(text);
  return [0, 1, 2].map((before) => {
    const bytes = [...Array<number>(before).fill(0), ...own];
    let letters = '';
    for (let bit = Math.ceil((before * 8) / 6) * 6; bit + 6 <= bytes.length * 8; bit += 6) {
      const at = bit >> 3;
      const two = ((bytes[at] ?? 0) << 8) | (bytes[at + 1] ?? 0);
      letters += LETTERS[(two >> (10 - (bit & 7))) & 63] ?? '';
    }
    return letters;
  });
}
