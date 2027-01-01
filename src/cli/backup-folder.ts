/**
 * Carries a copy from the folder of the service to that of the operator. Here and not in the service: a folder in a cloud or a network
 * can hang for 20 seconds and more, and would hold up every sign-in there. So it is also the very last thing that a command does.
 */
import type { Copy } from '../core/backup/asked.ts';
import { copiesToRemove } from '../core/backup/copies.ts';
import { checksumStore, codeIn, findFolder, OUTBOX, putInto } from '../local/index.ts';
import type { CliIo } from './io.ts';

/** More than any copy has. */
export const MAX_COPY_BYTES = 8 * 1024 * 1024;
const SLOW_MS = 3_000;

const WHY: Readonly<Record<string, string>> = {
  ENOENT: 'the folder is not there. Is the disk or the network connected?', ENOTDIR: 'that is no folder', EACCES: 'the folder may not be written to', EPERM: 'the folder may not be written to, or another program has the file open', EROFS: 'the folder can only be read', ENOSPC: 'the disk is full', EBUSY: 'another program has the file open',
};
export const whyNot = (error: unknown): string => WHY[codeIn(error)] ?? `the folder can't be used (${codeIn(error)})`;

/** `there`: it was already. Otherwise it was written, or a reason why not. */
export async function carry(data: string | undefined, { folder, name, ready }: Copy): Promise<'there' | 'written' | { readonly why: string }> {
  const own = findFolder(data);
  const bytes = own === null ? null : checksumStore(own, OUTBOX, MAX_COPY_BYTES).read(ready);
  if (bytes === null) return { why: 'the service could not lay the copy ready. Is its disk full?' };
  try {
    const put = await putInto(folder, name, bytes, (names) => copiesToRemove(names, name));
    return put === 'different' ? { why: 'what was written there came back different' } : put;
  } catch (error) {
    return { why: whyNot(error) };
  }
}

/** After everything else is done and said. A backup that fails takes nothing back, so the exit code stays. */
export async function carryOn(io: CliIo, data: string | undefined, copy: Copy): Promise<void> {
  const slow = setTimeout(() => {
    io.err(`Waiting for the folder of the backup, ${copy.folder}. Everything else is done, so Ctrl+C does no harm.`);
  }, SLOW_MS);
  const result = await carry(data, copy);
  clearTimeout(slow);
  if (result === 'written') io.out('Backup written.');
  if (typeof result === 'object') io.err(`NO BACKUP of this state: ${result.why}. It goes to ${copy.folder}. The next unlock tries again, and "twarrant backup" does it now`);
}
