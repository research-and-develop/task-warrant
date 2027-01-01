/** The names of the files of a backup, and which of them may go. */
import { isDay } from '../../kit/time/index.ts';

export interface CopyName {
  /** Of the vault. Random, so that two in one folder leave each other alone. */
  readonly id: string;
  /** Goes up with every copy. A clock can be wrong, this can't. */
  readonly number: number;
  readonly day: string;
}

/** The newest ones, and then the last one of so many earlier days. Ten in all. */
const [NEWEST, DAYS] = [5, 5];
export const MAX_COPIES = 999_999_999;
const NAME = /^taskwarrant-([0-9a-f]{8})-(\d{6,9})-(\d{4}-\d{2}-\d{2})\.backup$/;

export const copyName = ({ id, number, day }: CopyName): string => `taskwarrant-${id}-${String(number).padStart(6, '0')}-${day}.backup`;

/** Null: it isn't ours. Also for the double that a cloud makes, whose name has something in addition. */
export function readCopyName(name: string): CopyName | null {
  const [, id = '', number = '', day = ''] = NAME.exec(name) ?? [];
  return isDay(day) && copyName({ id, number: Number(number), day }) === name ? { id, number: Number(number), day } : null;
}

/** Of these names, the last one of each vault, by its number. */
export function newestCopies(names: readonly string[]): readonly string[] {
  const newest = new Map<string, CopyName>();
  for (const name of names) {
    const copy = readCopyName(name);
    if (copy !== null && copy.number > (newest.get(copy.id)?.number ?? -1)) newest.set(copy.id, copy);
  }
  return [...newest.values()].map(copyName).sort();
}

/** Those of the same vault that are more than enough once `written` is there. Never one with a higher number: nobody here knows what that is. */
export function copiesToRemove(names: readonly string[], written: string): readonly string[] {
  const last = readCopyName(written);
  if (last === null) return [];
  const older = names.map(readCopyName).filter((copy) => copy !== null).filter(({ id, number }) => id === last.id && number < last.number).sort((a, b) => b.number - a.number);
  const [kept, rest] = [[last, ...older.slice(0, NEWEST - 1)], older.slice(NEWEST - 1)];
  const days = new Set(kept.map(({ day }) => day));
  const lastOfDays = rest.filter(({ day }) => !days.has(day) && days.add(day)).slice(0, DAYS);
  return rest.filter((copy) => !lastOfDays.includes(copy)).map(copyName);
}
