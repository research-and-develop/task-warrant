/** Repository files for the guards. Paths are repo-relative with forward slashes. */
import { globSync, readFileSync } from 'node:fs';
import path from 'node:path';

export const ROOT = path.resolve(import.meta.dirname, '..', '..', '..');

export interface RepoFile {
  readonly path: string;
  readonly text: string;
}

export const readText = (file: string): string => readFileSync(path.join(ROOT, file), 'utf8');

export const readJson = (file: string): unknown => JSON.parse(readText(file));

/** Files matching the globs, sorted. A glob that matches nothing is an error: a guard must never pass by scanning nothing. */
export function repoFiles(globs: readonly string[]): RepoFile[] {
  const paths = globs.flatMap((glob) => {
    const found = globSync(glob, { cwd: ROOT }).map((file) => file.split(path.sep).join('/'));
    if (found.length === 0) throw new Error(`no file matches ${glob}`);
    return found;
  });
  return [...new Set(paths)].sort().map((file) => ({ path: file, text: readText(file) }));
}
