/** What is said about the backup, checked at both ends. */
import type { AskedBackup, BackupAnswer, Copy, ServerChange } from '../core/backup/asked.ts';
import { MAX_COPIES } from '../core/backup/copies.ts';
import { MAX_SERVERS } from '../core/servers/server.ts';
import { choice, integer, list, literal, object, orNull, type Schema, string } from '../kit/schema/index.ts';

const text = (maxLength: number) => string({ maxLength, pattern: '^[^]*$', description: 'a text' });
const flag: Schema<boolean> = { jsonSchema: { type: 'boolean' }, parse: (value, path) => (value === true ? literal(true) : literal(false)).parse(value, path) };
const checksum = string({ maxLength: 64, pattern: '^[0-9a-f]{64}$', description: 'a checksum' });
const count = integer({ min: 0 });
const folder = text(2_000);
/** As somebody pastes it. The service says what is wrong with it. */
const key = text(1_000);

/** The name can't lead out of a folder. */
export const copy: Schema<Copy> = object({ folder, name: string({ maxLength: 64, pattern: '^taskwarrant-[0-9a-z-]+\\.backup$', description: 'the name of a copy' }), ready: checksum });

export const askedBackup: Schema<AskedBackup> = choice<AskedBackup>('do', {
  state: object({ do: literal('state') }),
  new_key: object({ do: literal('new_key') }),
  on: object({ do: literal('on'), folder, key: orNull(key) }),
  off: object({ do: literal('off') }),
  look: object({ do: literal('look'), file: checksum, key }),
  restore: object({ do: literal('restore'), folder }),
});

const names = list(text(100), { maxItems: MAX_SERVERS });
const change: Schema<ServerChange> = object({ name: text(100), login: flag, key: flag, other: names, brings: names, loses: names });
type With<S extends BackupAnswer['status']> = Extract<BackupAnswer, { readonly status: S }>;
const looked: Schema<With<'copy'>> = object({
  status: literal('copy'), number: integer({ min: 1, max: MAX_COPIES }), made: text(40), computer: text(40), is_damaged: flag, has_backup: flag,
  brings: names, loses: names, changes: list(change, { maxItems: 100 }), more_changes: count, more_losing: count, same: count,
});
const [state, shown, done]: [Schema<With<'state'>>, Schema<With<'key'>>, Schema<With<'done'>>] = [
  object({ status: literal('state'), copy: orNull(copy) }), object({ status: literal('key'), key: text(100) }), object({ status: literal('done'), copy: orNull(copy) }),
];
export const backupAnswers = { state, key: shown, done, copy: looked };
