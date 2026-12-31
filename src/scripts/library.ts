/** Which scripts are trusted, and their copies. The checksum of the list stands in the seal of the sign-in, and each checksum in the list. */
import { createHash } from 'node:crypto';

import { SCRIPT_NAME } from '../core/scripts/header.ts';
import { canonical, readScript, type Script } from '../core/scripts/script.ts';
import { parseJson } from '../kit/json/index.ts';
import { anything, integer, list, literal, object, type Schema, string } from '../kit/schema/index.ts';

/** Where the bytes are, by their checksum. It is believed nothing. */
export interface Bytes {
  read(checksum: string): Uint8Array | null;
  keep(checksum: string, bytes: Uint8Array): Promise<boolean>;
}

export interface Trusted {
  readonly name: string;
  readonly checksum: string;
  /** When, in milliseconds since 1970. */
  readonly since: number;
}

/** In one service. Far more than one person reads. */
export const MAX_SCRIPTS = 500;

const checksum = string({ maxLength: 64, pattern: '^[0-9a-f]{64}$', description: 'a checksum' });
const entry = object({ name: string({ maxLength: 64, pattern: SCRIPT_NAME.source, description: 'a name' }), checksum, since: integer({ min: 0, max: 8_640_000_000_000_000 }) });
const listSchema = object({ version: literal(1), scripts: list(entry, { maxItems: MAX_SCRIPTS }) });
const text: Schema<string> = string({ maxLength: 1_000_000, pattern: '^[^]*$', description: 'a text' });
const parts = list(anything(), { maxItems: 100 });
const pathAndText = list(text, { maxItems: 2 });

const MAX_JSON = 1024 * 1024;

const sha256 = (bytes: Uint8Array | string): string => createHash('sha256').update(bytes).digest('hex');

export const checksumOf = (script: Script): string => sha256(canonical(script));

/** Null: it isn't there, or not as it was. Then nothing is trusted. */
export function trustedIn(bytes: Pick<Bytes, 'read'>, listed: string): readonly Trusted[] | null {
  const parsed = listSchema.parse(jsonOf(bytes.read(listed), listed));
  return parsed.ok ? parsed.value.scripts : null;
}

/** The copy, whole and unchanged, or null. */
export function copyOf(bytes: Pick<Bytes, 'read'>, wanted: string): Script | null {
  const whole = parts.parse(jsonOf(bytes.read(wanted), wanted));
  if (!whole.ok) return null;
  const [first, ...others] = whole.value;
  const own = text.parse(first);
  const files = others.flatMap((other) => {
    const file = pathAndText.parse(other);
    return file.ok ? [{ path: file.value[0] ?? '', text: file.value[1] ?? '' }] : [];
  });
  // Whatever got lost on the way here changes the checksum.
  const read = own.ok ? readScript({ text: own.value, files }) : null;
  return read?.ok === true && checksumOf(read.script) === wanted ? read.script : null;
}

/** What nobody made on purpose has the right checksum, so whatever is in it was ours once. */
function jsonOf(bytes: Uint8Array | null, wanted: string): unknown {
  if (bytes === null || sha256(bytes) !== wanted) return null;
  const json = parseJson(Buffer.from(bytes).toString('utf8'), { maxLength: MAX_JSON, maxDepth: 4 });
  return json.ok ? json.value : null;
}

export interface Prepared {
  /** Goes into the seal. Until then the list before counts. */
  readonly checksum: string;
  /** Everything that the list needs, itself included. */
  readonly needed: ReadonlySet<string>;
}

/** Keeps the copies and a new list. Null when that didn't work, and then nothing has changed. */
export async function prepare(bytes: Bytes, all: readonly Trusted[], added: readonly Script[]): Promise<Prepared | null> {
  for (const script of added) if (!(await bytes.keep(checksumOf(script), Buffer.from(canonical(script))))) return null;
  const scripts = [...all].sort((a, b) => (a.name < b.name ? -1 : 1));
  const written = Buffer.from(JSON.stringify({ version: 1, scripts }));
  const listed = sha256(written);
  return (await bytes.keep(listed, written)) ? { checksum: listed, needed: neededBy(listed, scripts) } : null;
}

export const neededBy = (listed: string, scripts: readonly Trusted[]): ReadonlySet<string> => new Set([listed, ...scripts.map((one) => one.checksum)]);
