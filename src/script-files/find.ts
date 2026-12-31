/** Scripts as they lie in a repository. Reads, and never runs or changes anything. */
import { closeSync, fstatSync, lstatSync, openSync, readdirSync, readFileSync, readSync, statSync } from 'node:fs';
import path from 'node:path';

import { readHeader } from '../core/scripts/header.ts';
import { headerOf, MAX_SCRIPT_BYTES, type Problem, readScript, type ReadScript, type ScriptFile, withOurLineEnds } from '../core/scripts/script.ts';

export interface Found {
  /** The full path. */
  readonly place: string;
  /** Only to be shown: Git sets a new one at each clone. */
  readonly modified: Date;
  readonly read: ReadScript;
}

export interface Search {
  readonly found: readonly Found[];
  /** Programs in there that say nothing about themselves. */
  readonly silent: readonly string[];
}

/** The place that was given can't be searched. */
export class NoScripts extends Error {}

/** Where the first lines are, however many arguments they name. */
const HEAD_BYTES = 32 * 1024;
const MOST_FILES = 20_000;
const DEEPEST = 12;
/** Somebody meant to write a script for us, and it doesn't count as they wrote it. Not in a text about scripts, so only in a program. */
const PROGRAM = /\.(?:sh|bash|py|[cm]?js)$/i;
const MEANT = /^(?:[^\n]*\n){0,9}[^\n\w]*twarrant:/i;
/** Nobody keeps scripts of their own there, and it can be huge. */
const LEFT_OUT: ReadonlySet<string> = new Set(['node_modules']);

/** One script, or all in a folder and below. Links are not followed: they could lead anywhere. */
export function findScripts(given: string): Search {
  const place = path.resolve(given);
  const kind = kindOf(place);
  if (kind === 'file') return { found: [scriptAt(place)], silent: [] };
  if (kind === null) throw new NoScripts('there is no such file or folder');
  const [found, silent]: [Found[], string[]] = [[], []];
  for (const file of filesBelow(place)) {
    const head = textAt(file, HEAD_BYTES);
    if (head === null) {
      if (PROGRAM.test(file) && MEANT.test(lettersOf(file))) found.push(scriptAt(file));
      continue;
    }
    const text = withOurLineEnds(head);
    const isProgram = text.startsWith('#!');
    if ((isProgram && readHeader(text) !== null) || ((isProgram || PROGRAM.test(file)) && MEANT.test(text))) found.push(scriptAt(file));
    else if (isProgram) silent.push(file);
  }
  return { found, silent };
}

/** In the order of their names, so that two runs show the same. */
function filesBelow(place: string): readonly string[] {
  const files: string[] = [];
  let seen = 0;
  const look = (folder: string, depth: number) => {
    for (const entry of readdirSync(folder, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      seen += 1;
      if (seen > MOST_FILES) throw new NoScripts(`there are more than ${MOST_FILES} files. Name a folder that holds the scripts only`);
      const at = path.join(folder, entry.name);
      if (entry.isFile()) files.push(at);
      else if (entry.isDirectory() && depth < DEEPEST && !entry.name.startsWith('.') && !LEFT_OUT.has(entry.name)) look(at, depth + 1);
    }
  };
  try {
    look(place, 0);
  } catch (error) {
    throw error instanceof NoScripts ? error : new NoScripts('a folder in it can\'t be read');
  }
  return files;
}

/** Read once. What is shown to a person and what is kept later are these bytes. */
function scriptAt(place: string): Found {
  const wrong = (problem: Problem, modified = new Date(0)): Found => ({ place, modified, read: { ok: false, problems: [problem] } });
  const text = textAt(place, MAX_SCRIPT_BYTES * 2);
  if (text === null) return wrong({ path: null, line: null, expected: 'a file that can be read, as UTF-8' });
  const modified = [statSync(place).mtime];
  const header = headerOf(text);
  if (!header.ok) return { place, modified: newest(modified), read: header };
  const files: ScriptFile[] = [];
  for (const name of header.header.files) {
    const at = path.join(path.dirname(place), ...name.split('/'));
    const file = isPlainBelow(path.dirname(place), name) ? textAt(at, MAX_SCRIPT_BYTES * 2) : null;
    if (file === null) return wrong({ path: name, line: null, expected: 'a file below the script that can be read, as UTF-8, and no link' }, newest(modified));
    modified.push(statSync(at).mtime);
    files.push({ path: name, text: file });
  }
  return { place, modified: newest(modified), read: readScript({ text, files }) };
}

const newest = (dates: readonly Date[]): Date => new Date(Math.max(...dates.map(Number)));

/** No part of the way is a link. */
function isPlainBelow(folder: string, name: string): boolean {
  const parts = name.split('/');
  return parts.every((_, at) => {
    const stats = lstatSync(path.join(folder, ...parts.slice(0, at + 1)), { throwIfNoEntry: false });
    return at === parts.length - 1 ? stats?.isFile() === true : stats?.isDirectory() === true;
  });
}

function kindOf(place: string): 'file' | 'folder' | null {
  const stats = statSync(place, { throwIfNoEntry: false });
  return stats?.isFile() === true ? 'file' : stats?.isDirectory() === true ? 'folder' : null;
}

/** What can be read of a file that isn't UTF-8. PowerShell writes UTF-16, which is the same letters with zeros between them. */
function lettersOf(file: string): string {
  try {
    return readFileSync(file).subarray(0, HEAD_BYTES).toString('latin1').replaceAll('\0', '');
  } catch {
    return '';
  }
}

/** The beginning, up to so many bytes. Null: it can't be read, or isn't UTF-8. */
function textAt(file: string, most: number): string | null {
  let descriptor: number | null = null;
  try {
    descriptor = openSync(file, 'r');
    const stats = fstatSync(descriptor);
    if (!stats.isFile()) return null;
    const bytes = new Uint8Array(Math.min(stats.size, most));
    const read = bytes.subarray(0, readSync(descriptor, bytes));
    // Only a beginning may end in the middle of a character.
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(read, { stream: stats.size > most });
  } catch {
    return null;
  } finally {
    if (descriptor !== null) closeSync(descriptor);
  }
}
