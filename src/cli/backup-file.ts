/** A copy that somebody wants to see or bring back: found, handed to the service, and told in words. */
import { createHash } from 'node:crypto';
import path from 'node:path';

import type { Looked, ServerChange } from '../core/backup/asked.ts';
import { newestCopies, readCopyName } from '../core/backup/copies.ts';
import { fileNameOf } from '../core/backup/head.ts';
import type { FarDesk } from '../link/index.ts';
import { bytesAt, checksumStore, codeIn, findFolder, INBOX, kindAt, namesAt, proveWritable } from '../local/index.ts';
import { headAt, MAX_COPY_BYTES, whyNot, withStop } from './backup-folder.ts';
import { counted } from './count-text.ts';
import { answerTo, LEFT, QUESTIONS, type Session, Stopped, stopped, tooOften } from './person.ts';
import { localTime } from './time-text.ts';

/** Said before anybody signs in. Makes the last folder of the path when it is missing. */
export async function mustBeWritable(folder: string, data: string | undefined): Promise<void> {
  const own = findFolder(data)?.path;
  if (own !== undefined && !path.relative(own, folder).startsWith('..') && !path.isAbsolute(path.relative(own, folder))) throw new Stopped(`that is the folder of TaskWarrant itself. A backup belongs somewhere else. ${LEFT}`);
  try {
    await proveWritable(folder);
  } catch (error) {
    throw new Stopped(`${folder}: ${withStop(whyNot(error))} ${LEFT}`);
  }
}

/** The file itself, or the newest one in that folder. */
export async function chosenCopy(at: string): Promise<string> {
  const { isFolder } = await kindAt(at).catch((error: unknown) => {
    throw new Stopped(`${at}: ${withStop(codeIn(error) === 'ENOENT' ? 'there is nothing' : whyNot(error))} ${LEFT}`);
  });
  return isFolder ? newestIn(at, null) : at;
}

/** `id` null: of whichever vault, as long as there is only one. One whose name says something else than its first line was renamed, and is passed over. */
export async function newestIn(folder: string, id: string | null): Promise<string> {
  const names = await namesAt(folder).catch((error: unknown) => {
    throw new Stopped(`${folder}: ${withStop(whyNot(error))} ${LEFT}`);
  });
  const newest = await honestOnes(folder, names.filter((name) => id === null || readCopyName(name)?.id === id));
  const [first, ...others] = newest;
  if (first === undefined) throw new Stopped(`there is no copy in ${folder}. ${LEFT}`);
  if (others.length > 0) throw new Stopped(`the copies there are of ${newest.length} different vaults. Say which one. The newest of each: ${newest.join(', ')}. ${LEFT}`);
  return path.join(folder, first);
}

async function honestOnes(folder: string, names: readonly string[]): Promise<readonly string[]> {
  const newest = newestCopies(names);
  const renamed = new Set<string>();
  for (const name of newest) {
    const head = await headAt(path.join(folder, name)).catch(() => null);
    if (head !== null && fileNameOf(head) !== name) renamed.add(name);
  }
  return renamed.size === 0 ? newest : honestOnes(folder, names.filter((name) => !renamed.has(name)));
}

const PROBLEMS: Readonly<Record<string, string>> = {
  no_backup: 'that is no backup of TaskWarrant', newer: 'a later version of TaskWarrant made this backup. Use that one', damaged: 'this copy is damaged. Take the one before it',
};

/** Asks for the recovery key until it fits. Afterwards the service has in its memory what it needs. */
export async function lookInto(session: Session, desk: FarDesk, file: string, data: string | undefined): Promise<Looked> {
  const own = findFolder(data);
  const bytes = await readCopy(file);
  const checksum = createHash('sha256').update(bytes).digest('hex');
  const inbox = own === null ? null : checksumStore(own, INBOX, MAX_COPY_BYTES);
  if (inbox === null || !(await inbox.keep(checksum, bytes))) throw stopped('not_saved');
  try {
    return await looked(session, desk, file, checksum);
  } finally {
    inbox.drop(checksum);
  }
}

async function looked({ terminal }: Session, desk: FarDesk, file: string, checksum: string): Promise<Looked> {
  for (let tried = 0; tried < QUESTIONS; tried++) {
    const answer = await desk.ask('backup', { do: 'look', file: checksum, key: await answerTo(terminal, 'Recovery key: ', 'hidden') });
    if (answer.status === 'copy') return answer;
    if (answer.status === 'bad_key') terminal.say('That is no recovery key, or there is a mistake in it. It has 14 groups of four characters, in one line.');
    else if (answer.status === 'other_key') terminal.say('That is a recovery key, but this copy was made with another one.');
    else throw answer.status in PROBLEMS ? new Stopped(`${file}: ${PROBLEMS[answer.status] ?? ''}. ${LEFT}`) : stopped(answer.status);
  }
  throw tooOften();
}

async function readCopy(file: string): Promise<Uint8Array> {
  try {
    const { size } = await kindAt(file);
    if (size > MAX_COPY_BYTES) throw new Stopped(`${file}: ${PROBLEMS['no_backup'] ?? ''}. ${LEFT}`);
    return await bytesAt(file);
  } catch (error) {
    throw error instanceof Stopped ? error : new Stopped(`${file}: ${withStop(whyNot(error))} ${LEFT}`);
  }
}

const row = (label: string, text: string): string => `${label.padEnd(14)}${text}`;

/** What is in it, compared with what is here now. */
export function contentText({ number, made, computer, is_damaged: isDamaged, brings, loses, changes, more_changes: more, more_losing: losing, same }: Looked, file: string): readonly string[] {
  return [
    '',
    row('Copy', file),
    row('Made', `${localTime(made)}${computer === '' ? '' : ` on ${computer}`}, number ${number}`),
    ...(isDamaged ? [row('DAMAGED', 'what is here now can\'t be read, so nobody knows what else was in it')] : []),
    ...(same > 0 ? [row('The same', counted(same, 'server'))] : []),
    ...(brings.length > 0 ? [row('Brings back', brings.join(', '))] : []),
    ...changes.map((change, at) => row(at === 0 ? 'Changes' : '', `${change.name}: ${changeText(change)}`)),
    ...(more > 0 ? [row('', `and ${more} more${losing > 0 ? `, and ${losing} of them LOSE secrets` : ''}`)] : []),
    ...(loses.length > 0 ? [row('LOSES', `${loses.join(', ')}, here now and not in the copy`)] : []),
    '',
  ];
}

function changeText({ login, key, other, brings, loses }: ServerChange): string {
  return [
    ...(login ? ['another address, user or identity'] : []),
    ...(key ? ['another key'] : []),
    ...(other.length > 0 ? [`another ${other.join(', ')}`] : []),
    ...(brings.length > 0 ? [`brings back ${brings.join(', ')}`] : []),
    ...(loses.length > 0 ? [`LOSES ${loses.join(', ')}`] : []),
  ].join('; ');
}

/** Something that is here now would be gone. */
export const losesSomething = ({ loses, changes, more_changes: more, is_damaged: isDamaged }: Looked): boolean => isDamaged || loses.length + changes.length + more > 0;
