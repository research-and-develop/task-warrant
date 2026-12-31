/** A script with all its files, as the operator trusts it: text, and nothing that a person couldn't see. */
import { A_LANGUAGE, type Header, languageOf, type Mistake, readHeader } from './header.ts';

export interface ScriptFile {
  /** As the script names it, with `/`. */
  readonly path: string;
  readonly text: string;
}

export interface Script {
  readonly header: Header;
  readonly text: string;
  /** In the order of their paths. */
  readonly files: readonly ScriptFile[];
}

/** `path` null: the script itself. `line` null: all of it. */
export interface Problem {
  readonly path: string | null;
  readonly line: number | null;
  readonly expected: string;
}

export type ReadScript = { readonly ok: true; readonly script: Script } | { readonly ok: false; readonly problems: readonly Problem[] };

/** For the script and its files together. Nobody reads more. */
export const MAX_SCRIPT_BYTES = 100 * 1024;

/** The line ends of Windows count as ours: Git makes them at a clone, and Bash on Linux fails on them. */
export const withOurLineEnds = (text: string): string => text.replaceAll('\r\n', '\n');

const EXPECTED = {
  ours: 'a line such as "# twarrant: disk-report", with the name of the script. In JavaScript it begins with "//", and /* */ doesn\'t count',
  text: 'only text: no control characters but tab and line end, and no other kinds of line end',
  utf8: 'no other encoding than UTF-8',
  short: `at most ${MAX_SCRIPT_BYTES / 1024} KiB for the script and its files together`,
} as const;

/** The files that a script names, or what is wrong with it. Whoever calls it can fetch them then. */
export function headerOf(text: string): { readonly ok: true; readonly header: Header } | { readonly ok: false; readonly problems: readonly Problem[] } {
  const ours = withOurLineEnds(text);
  const read = readHeader(ours);
  if (read === null) return failed([...(languageOf(ours) === null ? [{ path: null, line: 1, expected: A_LANGUAGE }] : []), { path: null, line: 2, expected: EXPECTED.ours }]);
  return read.ok ? read : failed(read.mistakes.map((mistake: Mistake) => ({ path: null, ...mistake })));
}

/** `files` must be exactly those that the script names. */
export function readScript(given: { readonly text: string; readonly files: readonly ScriptFile[] }): ReadScript {
  const text = withOurLineEnds(given.text);
  const files = given.files.map((file) => ({ path: file.path, text: withOurLineEnds(file.text) })).sort((a, b) => (a.path < b.path ? -1 : 1));
  if ([text, ...files.map((file) => file.text)].reduce((sum, one) => sum + bytesIn(one), 0) > MAX_SCRIPT_BYTES) return failed([{ path: null, line: null, expected: EXPECTED.short }]);
  const read = headerOf(text);
  if (!read.ok) return read;
  const { header } = read;
  const problems: Problem[] = [];
  for (const { path, text: one } of [{ path: null, text }, ...files]) {
    if (!isPlain(one)) problems.push({ path, line: null, expected: EXPECTED.text });
    else if (ENCODING.test(one) || HIDING.test(one)) problems.push({ path, line: null, expected: EXPECTED.utf8 });
  }
  const named = [...header.files].sort();
  if (named.length !== files.length || named.some((path, at) => path !== files[at]?.path)) problems.push({ path: null, line: null, expected: 'exactly the files that it names' });
  return problems.length > 0 ? failed(problems) : { ok: true, script: { header, text, files } };
}

/** Always the same text for the same script, and never the same for two. */
export const canonical = ({ text, files }: Pick<Script, 'text' | 'files'>): string => JSON.stringify([text, ...files.map((file) => [file.path, file.text])]);

const failed = (problems: readonly Problem[]): { readonly ok: false; readonly problems: readonly Problem[] } => ({ ok: false, problems });

/** JavaScript ends a line at the last two as well. So what looks like one comment would be code. */
const CONTROL = /[^\P{Cc}\t\n]|[\p{Zl}\p{Zp}]/u;
/**
 * Python reads this in the first two lines, and then the text means something else than what is shown. A
 * script in any language can start Python with one of its files.
 */
const ENCODING = /^(?:[^\n]*\n)?[ \t]*#[^\n]*?coding[:=][ \t]*(?!utf-?8(?![\w.-]))[\w.-]/i;
/** The encodings that make code out of a comment, on any line: a shell can hand Python a part of its own text. */
const HIDING = /#[^\n]*?coding[:=][ \t]*[\w.-]*(?:escape|u(?:tf)?[-_]?7(?!\d))/i;
const isPlain = (text: string): boolean => text.isWellFormed() && !CONTROL.test(text);

/** As UTF-8. */
function bytesIn(text: string): number {
  let bytes = 0;
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x1_0000 ? 3 : 4;
  }
  return bytes;
}
