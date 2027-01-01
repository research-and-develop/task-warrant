/**
 * What an agent's program, the operator's commands and the service say to each
 * other: one JSON object per line. Internal, because all come in one package.
 * Three things still never change, or a new `twarrant lock` could not stop an
 * old service: a request, a reply, and that the operator needs no greeting.
 */
import { parseJson } from '../kit/json/index.ts';
import { anything, integer, object, record, string } from '../kit/schema/index.ts';

/** Goes up when an agent's call or its answer changes. */
export const FORMAT = 4;

export const MAX_LINE_BYTES = 256 * 1024;
/**
 * How much may wait for somebody who doesn't read. An agent can wait for 32 jobs at once, and the
 * answer about one, or about a group, is up to 200 KiB, when each character of its output takes six bytes on the way.
 */
export const MAX_UNREAD_BYTES = 8 * 1024 * 1024;
/** An agent's arguments may have 32 levels, and they are wrapped here. */
const MAX_DEPTH = 40;

const id = integer({ min: 1 });
const word = string({ maxLength: 32, pattern: '^[a-z_]+$', description: 'a word' });

/** An agent's first line. */
export const greeting = object({ format: integer({ min: 1 }) });
/** The answer to it, instead of a greeting. */
export const refusal = object({ refused: word });
export const request = object({ id, call: word, input: anything() });
/** Nobody waits for that answer any more. */
export const withdrawal = object({ withdraw: id });
export const reply = object({ id, answer: record() });

/** The value of a line, or undefined when it isn't strict JSON. */
export function readLine(text: string): unknown {
  const parsed = parseJson(text, { maxLength: MAX_LINE_BYTES, maxDepth: MAX_DEPTH });
  return parsed.ok ? parsed.value : undefined;
}
