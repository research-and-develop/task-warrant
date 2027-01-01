/** The first line of a backup, which anybody can read. Public: contracts/v1/backup.md. Nothing proves it before the rest was opened. */
import { parseJson } from '../../kit/json/index.ts';
import { integer, literal, object, record, string, type TypeOf } from '../../kit/schema/index.ts';
import { isUtcTime } from '../../kit/time/index.ts';
import { copyName, MAX_COPIES } from './copies.ts';

const [MAX_BYTES, NEW_LINE, MARK] = [1_000, 10, '^[0-9a-f]{16}$'];
export const COPY_VERSION = 1;

const headSchema = object({
  taskwarrant_backup: literal(COPY_VERSION),
  vault: string({ maxLength: 8, pattern: '^[0-9a-f]{8}$', description: 'an id' }),
  number: integer({ min: 1, max: MAX_COPIES }),
  state: string({ maxLength: 16, pattern: MARK, description: 'the mark of a state' }),
  made: string({ maxLength: 24, pattern: '^[0-9TZ:.-]+$', description: 'a time' }),
  computer: string({ maxLength: 32, pattern: '^[a-z0-9-]*$', description: 'a name' }),
  key: string({ maxLength: 16, pattern: MARK, description: 'the mark of a key' }),
});
export type CopyHead = TypeOf<typeof headSchema>;

export const fileNameOf = ({ vault, number, made }: Pick<CopyHead, 'vault' | 'number' | 'made'>): string => copyName({ id: vault, number, day: made.slice(0, 10) });

/** Of the vault that a copy was made of. `ready`: its checksum. */
export const stateOf = (ready: string): string => ready.slice(0, 16);

/** `no_backup`: something else. `newer`: a later TaskWarrant made it. `end`: where the rest begins. */
export function readHead(bytes: Uint8Array): { readonly head: CopyHead; readonly end: number } | 'no_backup' | 'newer' | 'damaged' {
  const end = bytes.subarray(0, MAX_BYTES).indexOf(NEW_LINE) + 1;
  // Ours has only ASCII.
  const json = parseJson(String.fromCharCode(...bytes.subarray(0, end)), { maxLength: MAX_BYTES, maxDepth: 2 });
  const read = record().parse(json.ok ? json.value : null);
  const version = read.ok ? read.value['taskwarrant_backup'] : undefined;
  if (typeof version === 'number' && version > COPY_VERSION) return 'newer';
  const head = headSchema.parse(read.ok ? read.value : null);
  if (!head.ok || !isUtcTime(head.value.made)) return typeof version === 'number' ? 'damaged' : 'no_backup';
  return { head: head.value, end };
}

export function headOf(bytes: Uint8Array): CopyHead | null {
  const read = readHead(bytes);
  return typeof read === 'string' ? null : read.head;
}
