/** What a script says about itself in its first lines. The standard for every script: contracts/v1/scripts.md. */

export const LANGUAGES = ['bash', 'sh', 'python3', 'node'] as const;
export type Language = (typeof LANGUAGES)[number];

/** What an agent has to choose. None of the values can be code, an option, a path or an address. */
export type Argument = { readonly name: string } & (
  | { readonly kind: 'number'; readonly min: number; readonly max: number }
  | { readonly kind: 'one-of'; readonly words: readonly string[] }
  | { readonly kind: 'name' }
);

export interface Header {
  readonly language: Language;
  readonly name: string;
  readonly about: string;
  /** Null: it says that it only reads. */
  readonly changes: string | null;
  /** How it gets into the target. Null: it doesn't. */
  readonly login: 'ssh' | null;
  readonly secrets: readonly string[];
  readonly args: readonly Argument[];
  readonly files: readonly string[];
  /** So long it may take. */
  readonly minutes: number;
}

/** Safe to show: it names what is expected, never what was found. */
export interface Mistake {
  /** The first line is 1. */
  readonly line: number;
  readonly expected: string;
}

export type ReadHeader = { readonly ok: true; readonly header: Header } | { readonly ok: false; readonly mistakes: readonly Mistake[] };

/** A kind and its values as they stand in the script. */
export function kindText(argument: Argument): string {
  switch (argument.kind) {
    case 'number':
      return `number ${argument.min} ${argument.max}`;
    case 'one-of':
      return `one-of ${argument.words.join(' ')}`;
    case 'name':
      return 'name';
  }
}

export const SCRIPT_NAME = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;
/** Nothing in it means anything to a shell. It can't be an option, a path or an address: those have a dot, or are a number. */
export const PLAIN_NAME = /^[A-Za-z][A-Za-z0-9_-]{0,99}$/;
/** One of a few that stand in the script, so whoever reads it sees them. */
const WORD = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
const ARGUMENT_NAME = /^[a-z][a-z0-9-]{0,31}$/;
const SECRET_NAME = /^[A-Z][A-Z0-9_]{0,63}$/;
const FILE_PART = /^[A-Za-z0-9_][A-Za-z0-9._-]*$/;
/** Windows takes these for devices, with any ending. */
const DEVICE = /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i;
/** Never below zero: `-1` is an option to most programs. */
const WHOLE_NUMBER = /^(?:0|[1-9]\d{0,14})$/;

/** Those that we set, those that a shell sets or reads itself, and those that decide what a program loads. */
const OURS: ReadonlySet<string> = new Set(['PATH', 'PATHEXT', 'HOME', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'TEMP', 'TMP', 'TMPDIR', 'SYSTEMROOT', 'SYSTEMDRIVE', 'WINDIR', 'COMSPEC', 'LANG', 'PWD', 'OLDPWD', 'SHELL', 'SHLVL', 'IFS', 'ENV', 'CDPATH', 'GLOBIGNORE', 'PERL5OPT', 'PERL5LIB', 'PERL5DB', 'RUBYOPT', 'RUBYLIB', 'SHELLOPTS', 'UID', 'EUID', 'PPID', 'GROUPS', 'PS1', 'PS2', 'PS3', 'PS4', 'PROMPT_COMMAND', 'RANDOM', 'SRANDOM', 'SECONDS', 'EPOCHSECONDS', 'EPOCHREALTIME', 'LINENO', 'HOSTNAME', 'HOSTTYPE', 'MACHTYPE', 'OSTYPE', 'OPTIND', 'OPTARG', 'OPTERR', 'REPLY', 'DIRSTACK', 'FUNCNAME', 'PIPESTATUS', 'MAPFILE', 'HISTFILE', 'INPUTRC', 'POSIXLY_CORRECT', 'TERM', 'USER', 'USERNAME', 'USERDOMAIN', 'LOGNAME', 'LOGONSERVER', 'APPDATA', 'LOCALAPPDATA', 'PSMODULEPATH', 'PSEXECUTIONPOLICYPREFERENCE', 'GIT_TERMINAL_PROMPT', 'GIT_ASKPASS', 'GIT_SSH', 'GIT_SSH_COMMAND', 'GCM_INTERACTIVE', 'SSH_ASKPASS', 'SSH_AUTH_SOCK']);
const OUR_BEGINNINGS = ['ARG_', 'TWARRANT_', 'LC_', 'LD_', 'DYLD_', 'BASH', 'NODE_', 'PYTHON', 'MSYS', 'CYGWIN', 'GIT_CONFIG'];

/** What a script can say about itself. */
export const KEYS = ['twarrant', 'about', 'changes', 'login', 'minutes', 'secret', 'arg', 'file'] as const;
/** `text` in characters, `each`: how many lines of the same key, `words` in one `one-of`. */
export const LIMITS = { minutes: 60, each: 20, words: 50, text: 200 } as const;
const MAX_PATH = 200;

const FIRST_LINE = /^#! ?(?:\/usr\/bin\/env |(?:\/usr(?:\/local)?)?\/bin\/)(\S+)$/;
const isLanguage = (text: string): text is Language => LANGUAGES.some((language) => language === text);

/** What its first line says, or null. */
export function languageOf(text: string): Language | null {
  const found = FIRST_LINE.exec(text.split('\n', 1)[0] ?? '')?.[1] ?? '';
  return isLanguage(found) ? found : null;
}

/** For its first line. */
export const A_LANGUAGE = `"#!/usr/bin/env" and one of ${LANGUAGES.join(', ')}`;

/** The first lines of a script, or null when it doesn't say that it is one of ours. `text` has only `\n` as line ends. */
export function readHeader(text: string): ReadHeader | null {
  const lines = text.split('\n');
  const language = languageOf(text);
  const said = commentsOf(lines);
  if (!said.some(({ key }) => key === 'twarrant')) return null;
  // To Bash "//" is the name of a program.
  const reading = new Reading(language === 'node' ? '//' : '#');
  if (language === null) reading.mistakes.push({ line: 1, expected: A_LANGUAGE });
  for (const [at, one] of said.entries()) reading.read(one, at === 0);
  return reading.end(language ?? 'sh', (said.at(-1)?.line ?? 1));
}

interface Said {
  readonly line: number;
  readonly mark: string;
  readonly key: string;
  readonly value: string;
}

/** Every comment from the second line on, up to the first line that is none. */
function commentsOf(lines: readonly string[]): readonly Said[] {
  const said: Said[] = [];
  for (const [at, text] of lines.entries()) {
    if (at === 0) continue;
    const comment = /^(#|\/\/)(.*)$/.exec(text);
    if (comment === null) break;
    const [, mark = '', rest = ''] = comment;
    const [, key = '', value = ''] = /^ ([a-z]+): (.*)$/.exec(rest) ?? [];
    said.push({ line: at + 1, mark, key, value });
  }
  return said;
}

const A_KEY = `one of ${KEYS.join(', ')}, as in "# about: What it is for". An empty line ends this part`;

class Reading {
  readonly mistakes: Mistake[] = [];
  readonly #mark: string;
  readonly #once = new Map<string, string>();
  readonly #secrets: string[] = [];
  readonly #args: Argument[] = [];
  readonly #files: string[] = [];

  constructor(mark: string) {
    this.#mark = mark;
  }

  read({ line, mark, key, value }: Said, isFirst: boolean): void {
    const wrong = mark !== this.#mark ? `"${this.#mark}" at the beginning, as in this language` : isFirst && key !== 'twarrant' ? 'twarrant and the name, before all others' : this.#take(key, value);
    if (wrong !== null) this.mistakes.push({ line, expected: wrong });
  }

  end(language: Language, lastLine: number): ReadHeader {
    // Not beside others: those may be why it seems to be missing.
    if (this.mistakes.length === 0) for (const key of ['about', 'changes']) if (!this.#once.has(key)) this.mistakes.push({ line: lastLine, expected: `a line "${key}: …" as well` });
    if (this.mistakes.length > 0) return { ok: false, mistakes: this.mistakes };
    const changes = this.#once.get('changes') ?? '';
    return {
      ok: true,
      header: { language, name: this.#once.get('twarrant') ?? '', about: this.#once.get('about') ?? '', changes: changes === NOTHING ? null : changes, login: this.#once.has('login') ? 'ssh' : null, secrets: this.#secrets, args: this.#args, files: this.#files, minutes: Number(this.#once.get('minutes') ?? 1) },
    };
  }

  /** What is wrong, or null. */
  #take(key: string, value: string): string | null {
    switch (key) {
      case 'twarrant':
        return this.#keep(key, value, SCRIPT_NAME.test(value), 'a name of small letters, digits and "-", at most 64');
      case 'about':
        return this.#keep(key, value, isText(value), `what it is for, at most ${LIMITS.text} characters, with single spaces`);
      case 'changes':
        return this.#keep(key, value.toLowerCase() === NOTHING ? NOTHING : value, isText(value), `"nothing", or what it changes, at most ${LIMITS.text} characters, with single spaces`);
      case 'login':
        return this.#keep(key, value, value === 'ssh', '"ssh", if it logs in to the target');
      case 'minutes':
        return this.#keep(key, value, WHOLE_NUMBER.test(value) && Number(value) >= 1 && Number(value) <= LIMITS.minutes, `how many minutes it may take, from 1 to ${LIMITS.minutes}`);
      case 'secret':
        return add(this.#secrets, value, isSecretName(value), 'a variable of capital letters, digits and "_", such as DB_PASSWORD, and none that a shell or TaskWarrant uses itself');
      case 'arg':
        return this.#argument(value);
      case 'file':
        return add(this.#files, value, isFilePath(value), 'the path of a file below this one, with "/", without spaces, ".." and links');
      default:
        return A_KEY;
    }
  }

  #keep(key: string, value: string, fits: boolean, expected: string): string | null {
    if (this.#once.has(key)) return `"${key}" only once`;
    this.#once.set(key, value);
    return fits ? null : expected;
  }

  #argument(value: string): string | null {
    const [name = '', kind = '', ...rest] = value.split(' ');
    if (!ARGUMENT_NAME.test(name)) return 'first the name of the argument, of small letters, digits and "-", at most 32';
    if (this.#args.some((other) => other.name === name)) return 'each argument only once';
    if (this.#args.length >= LIMITS.each) return `at most ${LIMITS.each} of these`;
    const argument = argumentOf(name, kind, rest);
    if (typeof argument === 'string') return argument;
    this.#args.push(argument);
    return null;
  }
}

const NOTHING = 'nothing';

function argumentOf(name: string, kind: string, rest: readonly string[]): Argument | string {
  switch (kind) {
    case 'name':
      return rest.length === 0 ? { name, kind } : 'nothing after "name"';
    case 'one-of': {
      const isGood = rest.length >= 2 && rest.length <= LIMITS.words && rest.every((word) => WORD.test(word)) && new Set(rest).size === rest.length;
      return isGood ? { name, kind, words: rest } : `after "one-of" 2 to ${LIMITS.words} different words of letters, digits, ".", "_" and "-"`;
    }
    case 'number': {
      const [min, max] = rest.map((text) => (WHOLE_NUMBER.test(text) ? Number(text) : Number.NaN));
      return rest.length === 2 && min !== undefined && max !== undefined && min <= max ? { name, kind, min, max } : 'after "number" the smallest and the largest whole number, from 0 on';
    }
    default:
      return 'after the name one of number, one-of, name';
  }
}

function add(all: string[], value: string, fits: boolean, expected: string): string | null {
  if (!fits) return expected;
  // Windows makes no difference between large and small letters.
  if (all.some((other) => other.toLowerCase() === value.toLowerCase())) return 'each only once';
  if (all.length >= LIMITS.each) return `at most ${LIMITS.each} of these`;
  all.push(value);
  return null;
}

/** Words with one space between them, none longer than a row: so it can't look like a row of its own when it is shown. */
const isText = (value: string): boolean => value.length <= LIMITS.text && value.split(' ').every((word) => /^\S{1,60}$/.test(word));

export const isSecretName = (name: string): boolean => SECRET_NAME.test(name) && !OURS.has(name) && !OUR_BEGINNINGS.some((beginning) => name.startsWith(beginning));

export function isFilePath(path: string): boolean {
  return path.length <= MAX_PATH && path.split('/').every((part) => FILE_PART.test(part) && !part.endsWith('.') && !DEVICE.test(part));
}
