/** How SSH writes values: https://www.rfc-editor.org/rfc/rfc4251#section-5 */

export function string(value: string | Uint8Array): Uint8Array {
  const bytes = Buffer.from(value);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(bytes.length);
  return Buffer.concat([length, bytes]);
}

/** A whole number from its bytes. One whose first bit is set would be read as negative. */
export function positive(bytes: Uint8Array): Uint8Array {
  const first = bytes.findIndex((byte) => byte !== 0);
  const short = first === -1 ? new Uint8Array() : bytes.subarray(first);
  return string((short[0] ?? 0) >= 0x80 ? Buffer.concat([Buffer.alloc(1), short]) : short);
}

/** The strings at the beginning, or null when there aren't so many. */
export function strings(bytes: Uint8Array, count: number): readonly Uint8Array[] | null {
  const all = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length);
  const found: Uint8Array[] = [];
  let at = 0;
  for (let one = 0; one < count; one++) {
    if (at + 4 > all.length) return null;
    const end = at + 4 + all.readUInt32BE(at);
    if (end > all.length) return null;
    found.push(all.subarray(at + 4, end));
    at = end;
  }
  return found;
}
