/**
 * Carries a copy from the folder of the service to that of the operator. Here and not in the service: a folder in a cloud or a network
 * can hang for 20 seconds and more, and would hold up every sign-in there. So it is also the very last thing that a command does.
 */
import path from 'node:path';

import type { Copy } from '../core/backup/asked.ts';
import { copiesToRemove, readCopyName } from '../core/backup/copies.ts';
import { type CopyHead, fileNameOf, headOf, stateOf } from '../core/backup/head.ts';
import { bytesAt, checksumStore, codeIn, findFolder, kindAt, namesAt, OUTBOX, putInto } from '../local/index.ts';
import type { CliIo } from './io.ts';

/** More than any copy has. */
export const MAX_COPY_BYTES = 8 * 1024 * 1024;
const SLOW_MS = 3_000;

const WHY: Readonly<Record<string, string>> = {
  ENOENT: 'the folder is not there. Is the disk or the network connected?', ENOTDIR: 'that is no folder', EACCES: 'the folder may not be written to', EPERM: 'the folder may not be written to, or another program has the file open', EROFS: 'the folder can only be read', ENOSPC: 'the disk is full', EBUSY: 'another program has the file open',
  // All that Node says on Windows about a folder in the network when the computer is off, the name is wrong or nobody signed in.
  UNKNOWN: 'the folder can\'t be reached. Is the computer that has it on, and are you signed in there?',
};
export const whyNot = (error: unknown): string => WHY[codeIn(error)] ?? `the folder can't be used (${codeIn(error)})`;

/** What the file says of itself. Null: nothing that makes sense. */
export async function headAt(file: string): Promise<CopyHead | null> {
  const { isFolder, size } = await kindAt(file);
  return isFolder || size > MAX_COPY_BYTES ? null : headOf(await bytesAt(file));
}

/** The same number or a higher one, of another state: then the folder of the service was set back, or there are two of it. Writing could replace what is newer. */
async function otherState({ folder, name, ready }: Copy): Promise<number | null> {
  const mine = readCopyName(name);
  for (const other of await namesAt(folder)) {
    const read = readCopyName(other);
    if (read === null || mine === null || read.id !== mine.id || read.number < mine.number) continue;
    const head = await headAt(path.join(folder, other)).catch((error: unknown) => {
      // Somebody has just removed it.
      if (codeIn(error) === 'ENOENT') return null;
      throw error;
    });
    if (head !== null && fileNameOf(head) === other && head.state !== stateOf(ready)) return read.number;
  }
  return null;
}

/** `next`: what helps, when it isn't to try again. */
export interface Failed { readonly why: string; readonly next: string | null }

/** `there`: it was already. Otherwise it was written, or a reason why not. */
export async function carry(data: string | undefined, { folder, name, ready }: Copy): Promise<'there' | 'written' | Failed> {
  const own = findFolder(data);
  const bytes = own === null ? null : checksumStore(own, OUTBOX, MAX_COPY_BYTES).read(ready);
  if (bytes === null) return { why: 'the service could not lay the copy ready. Is its disk full?', next: 'The next unlock tries again' };
  try {
    const other = await otherState({ folder, name, ready });
    if (other !== null) return { why: `number ${other} is there already, of another state. Was the folder of TaskWarrant set back, or is there a second one?`, next: 'This begins a new backup beside it: twarrant backup on <folder> --new-key' };
    const put = await putInto(folder, name, bytes, (names) => copiesToRemove(names, name));
    return put === 'different' ? { why: 'what was written there came back different', next: null } : put;
  } catch (error) {
    return { why: whyNot(error), next: null };
  }
}

export const withStop = (why: string): string => (why.endsWith('?') ? why : `${why}.`);

/** After everything else is done and said. A backup that fails takes nothing back, so the exit code stays. */
export async function carryOn(io: CliIo, data: string | undefined, copy: Copy): Promise<void> {
  const slow = setTimeout(() => {
    io.err(`Waiting for the folder of the backup, ${copy.folder}. Everything else is done, so Ctrl+C does no harm.`);
  }, SLOW_MS);
  const result = await carry(data, copy);
  clearTimeout(slow);
  if (result === 'written') io.out('Backup written.');
  if (typeof result === 'object') io.err(`NO BACKUP of this state: ${withStop(result.why)} It goes to ${copy.folder}. ${result.next ?? 'The next unlock tries again, and "twarrant backup" does it now'}`);
}
