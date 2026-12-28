/** Markdown reading for the docs guards. */
import { globSync } from 'node:fs';
import path from 'node:path';

import { type RepoFile, repoFiles, ROOT } from './files.ts';

const DOCS = ['*.md', 'docs/**/*.md', 'contracts/**/*.md', '.agents/skills/**/*.md', '.claude/skills/**/*.md'];

/** Older drafts of the brief that stay on the owner's disk, untracked. */
const UNTRACKED = /^TaskWarrant-Project-Setup/;

export const markdownFiles = (): RepoFile[] => repoFiles(DOCS).filter((file) => !UNTRACKED.test(file.path));

/** Documents under docs/, by id: the file name without .md. */
export const documentIds = (): string[] => globSync('docs/**/*.md', { cwd: ROOT }).map((file) => path.basename(file, '.md'));

/** The text outside code blocks and comments; line breaks are kept. */
export const prose = (text: string): string =>
  text.replace(/^(`{3,})[\s\S]*?^\1$/gm, blank).replace(/<!--[\s\S]*?-->/g, blank);

const blank = (text: string): string => text.replace(/[^\n]/g, '');

export function links(text: string): string[] {
  const withoutCode = prose(text).replace(/`[^`\n]*`/g, '');
  return [...withoutCode.matchAll(/\]\(([^)\s]+)\)/g)].map((match) => match[1] ?? '').filter((target) => !target.includes('{{'));
}

/** The anchors GitHub gives the headings of a document. */
export function anchors(text: string): Set<string> {
  const seen = new Map<string, number>();
  const result = new Set<string>();
  for (const [, heading] of prose(text).matchAll(/^#{1,6}\s+(.+?)\s*$/gm)) {
    const slug = (heading ?? '').toLowerCase().replace(/\]\([^)]*\)/g, '').replace(/[^\p{L}\p{N}\p{M} _-]/gu, '').replaceAll(' ', '-');
    const count = seen.get(slug) ?? 0;
    seen.set(slug, count + 1);
    result.add(count === 0 ? slug : `${slug}-${count}`);
  }
  return result;
}

/** `key: value` and `key: [a, b]` lines of the frontmatter, or null without one. */
export function frontmatter(text: string): Map<string, string | string[]> | null {
  const block = /^---\n([\s\S]*?)\n---\n/.exec(text)?.[1];
  if (block === undefined) return null;
  return new Map(
    block.split('\n').map((line) => {
      const [, key = line, value = ''] = /^([a-z]+): (.*)$/.exec(line) ?? [];
      const list = /^\[(.*)\]$/.exec(value)?.[1];
      return [key, list === undefined ? value : list.split(',').map((item) => item.trim()).filter((item) => item !== '')];
    }),
  );
}
