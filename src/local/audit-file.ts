/** Where the audit log is. A folder of its own, because it is up to three files that belong together. */
import { closeSync, existsSync, mkdirSync, openSync } from 'node:fs';
import path from 'node:path';

import type { DataFolder } from './folder.ts';
import { codeOf, LocalProblem } from './problem.ts';

const placeOf = ({ path: folder }: DataFolder): string => path.join(folder, 'audit', 'log.db');

/** The file of the log, or null when there is none. */
export function findAuditFile(folder: DataFolder): string | null {
  const file = placeOf(folder);
  if (existsSync(file)) return file;
  // The newest entries can be in the side file alone, and SQLite deletes one that belongs to no log.
  if (existsSync(`${file}-wal`)) {
    throw new LocalProblem(`${file} is gone, but ${path.basename(file)}-wal is still there and holds entries of it. Put it back, or move the whole folder "audit" away`);
  }
  return null;
}

/** The same, and makes an empty one when there is none, which only this account can read. */
export function auditFile(folder: DataFolder): string {
  const found = findAuditFile(folder);
  if (found !== null) return found;
  const file = placeOf(folder);
  try {
    mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    closeSync(openSync(file, 'a', 0o600));
  } catch (error) {
    throw new LocalProblem(`the audit log ${file} can't be made (${codeOf(error) ?? 'unknown reason'})`);
  }
  return file;
}
