/** The same text as different readers understand it, each letter with its place in the original. */
import { utf8 } from './base64.ts';

export interface View {
  readonly text: string;
  /** Where each letter of `text` begins and ends in the original. */
  readonly starts: Uint32Array;
  readonly ends: Uint32Array;
}

/** What stands there for one or more letters. Undefined: only itself. */
type Read = (text: string, at: number) => { readonly letters: string; readonly length: number } | undefined;

const NOTHING = { letters: '', length: 1 };
const isLineEnd = (code: number): boolean => code === 10 || code === 13;

/** Without line ends, because "base64" breaks its lines anywhere. */
export const plain = (text: string): View => viewOf(text, () => undefined);

/** With what stands for a letter in JSON, however much of it a program writes that way. */
export const fromJson = (text: string): View => viewOf(text, (all, at) => {
  if (all[at] !== '\\') return undefined;
  const code = /^[0-9a-f]{4}$/i.test(all.slice(at + 2, at + 6)) && all[at + 1] === 'u' ? Number.parseInt(all.slice(at + 2, at + 6), 16) : null;
  if (code !== null) return { letters: isLineEnd(code) ? '' : String.fromCharCode(code), length: 6 };
  const letters = SHORT[all[at + 1] ?? ''];
  return letters === undefined ? undefined : { letters, length: 2 };
});

const SHORT: Readonly<Record<string, string>> = { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '', r: '', t: '\t' };

/** Each letter is one byte here, as `bytesOf` gives them. */
export const fromWeb = (text: string): View => viewOf(text, (all, at) => {
  if (all[at] === '%' && /^[0-9a-f]{2}$/i.test(all.slice(at + 1, at + 3))) {
    const code = Number.parseInt(all.slice(at + 1, at + 3), 16);
    return { letters: isLineEnd(code) ? '' : String.fromCharCode(code), length: 3 };
  }
  if (all.charCodeAt(at) < 0x80) return undefined;
  const char = String.fromCodePoint(all.codePointAt(at) ?? 0);
  return { letters: bytesOf(char), length: char.length };
});

export const bytesOf = (text: string): string => utf8(text).map((byte) => String.fromCharCode(byte)).join('');

function viewOf(text: string, read: Read): View {
  // A letter becomes at most three bytes.
  const [starts, ends] = [new Uint32Array(text.length * 3), new Uint32Array(text.length * 3)];
  const parts: string[] = [];
  let [count, from] = [0, 0];
  for (let at = 0; at < text.length;) {
    const other = isLineEnd(text.charCodeAt(at)) ? NOTHING : read(text, at);
    if (other !== undefined) {
      parts.push(text.slice(from, at), other.letters);
      from = at + other.length;
    }
    const length = other?.length ?? 1;
    for (let letter = 0; letter < (other?.letters.length ?? 1); letter++) {
      starts[count] = at;
      ends[count++] = at + length;
    }
    at += length;
  }
  return { text: [...parts, text.slice(from)].join(''), starts, ends };
}
