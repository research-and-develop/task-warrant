/** Takes known secrets out of a text. It finds them as programs usually write them, not every way that somebody could think of. */
import { inBase64, insideBase64 } from './base64.ts';
import { bytesOf, fromJson, fromWeb, plain, type View } from './views.ts';

export interface Secret {
  /** Stands in its place. */
  readonly name: string;
  readonly value: string;
}

/**
 * Shorter parts of a secret, such as one line of a key, would also hide what is no secret. And whoever can choose
 * what is printed could try one letter after the other, and see which one is hidden.
 */
const SHORTEST_PART = 8;

/** Also the beginning of one at the very end, because a text may have been cut there. */
export function hide(text: string, secrets: readonly Secret[]): string {
  const owners = new Uint16Array(text.length);
  const views = [
    { view: plain(text), formsOf: asWritten },
    ...(text.includes('\\') ? [{ view: fromJson(text), formsOf: partsOf }] : []),
    ...(text.includes('%') ? [{ view: fromWeb(text), formsOf: inWeb }] : []),
  ];
  for (const { view, formsOf } of views) {
    for (const [at, { value }] of secrets.entries()) {
      const forms = new Set(formsOf(value.toWellFormed()).map((form) => form.replaceAll(/[\r\n]/g, '')));
      for (const form of forms) {
        if (form === '') continue;
        mark(view, form, owners, at + 1);
        markEnd(view, form, owners, at + 1);
      }
    }
  }
  return written(text, owners, secrets);
}

/** The two in the middle are found below too, but not where a "%" or a "\\" of something else stands right before them. */
const asWritten = (value: string): readonly string[] => [...partsOf(value), JSON.stringify(value).slice(1, -1), encodeURIComponent(value), inShell(value), ...formsInBase64(value)];

/** The whole, and each longer line of one with several. */
const partsOf = (value: string): readonly string[] => [value, ...value.split(/\r?\n/).filter((line) => line.length >= SHORTEST_PART)];

/** As "bash -x" shows it. */
const inShell = (value: string): string => value.replaceAll('\'', '\'\\\'\'');

/** Alone however short it is, also when the end of a line belongs to it. Inside something longer only what is long enough. */
const formsInBase64 = (value: string): readonly string[] =>
  [inBase64(value), inBase64(`${value}\n`), ...insideBase64(value).filter((form) => form.length >= SHORTEST_PART)].flatMap((form) => [form, form.replaceAll('+', '-').replaceAll('/', '_')]);

/** A form has "+" for a space. */
const inWeb = (value: string): readonly string[] => [...partsOf(value).flatMap((part) => [bytesOf(part), bytesOf(part).replaceAll(' ', '+')]), ...formsInBase64(value)];

/**
 * Also where two overlap: otherwise the rest of the second would stay. One that repeats itself, such as
 * "aaaa", is followed by its period, or each of its letters would be compared again and again.
 */
function mark({ text, starts, ends }: View, form: string, owners: Uint16Array, owner: number): void {
  const period = periodOf(form);
  let done = 0;
  for (let at = text.indexOf(form); at !== -1; at = text.indexOf(form, done - form.length + 1)) {
    let end = at + form.length;
    while (repeats(text, end, period)) end += period;
    own(owners, starts[at] ?? 0, ends[end - 1] ?? 0, owner);
    done = end;
  }
}

/** Half a letter: of UTF-8, of a web address or of JSON. */
const HALF = /(?:\ufffd|%[0-9a-f]?|\\(?:u[0-9a-f]{0,3})?)+$/i;

function markEnd({ text, starts, ends }: View, form: string, owners: Uint16Array, owner: number): void {
  const whole = text.slice(-form.length - 20).replace(HALF, '');
  const end = text.length - (text.slice(-form.length - 20).length - whole.length);
  for (let length = Math.min(form.length - 1, whole.length); length >= SHORTEST_PART; length--) {
    if (!whole.endsWith(form.slice(0, length))) continue;
    own(owners, starts[end - length] ?? 0, ends[text.length - 1] ?? 0, owner);
    return;
  }
}

function own(owners: Uint16Array, from: number, to: number, owner: number): void {
  for (let at = from; at < to; at++) if (owners[at] === 0) owners[at] = owner;
}

/** After how many characters it begins again: for "abcab" 3, and its whole length if it never does. */
function periodOf(form: string): number {
  const borders = new Uint32Array(form.length);
  let border = 0;
  for (let at = 1; at < form.length; at++) {
    while (border > 0 && form[at] !== form[border]) border = borders[border - 1] ?? 0;
    if (form[at] === form[border]) border++;
    borders[at] = border;
  }
  return form.length - border;
}

function repeats(text: string, end: number, period: number): boolean {
  if (end + period > text.length) return false;
  for (let at = end; at < end + period; at++) if (text.charCodeAt(at) !== text.charCodeAt(at - period)) return false;
  return true;
}

function written(text: string, owners: Uint16Array, secrets: readonly Secret[]): string {
  const parts: string[] = [];
  let from = 0;
  for (let at = 0; at < owners.length;) {
    const owner = owners[at] ?? 0;
    let end = at + 1;
    while (end < owners.length && owners[end] === owner) end++;
    if (owner !== 0) {
      parts.push(text.slice(from, at), `[${secrets[owner - 1]?.name ?? ''}]`);
      from = end;
    }
    at = end;
  }
  return [...parts, text.slice(from)].join('');
}
