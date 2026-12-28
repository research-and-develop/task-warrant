/**
 * JSON from an untrusted sender. `JSON.parse` silently keeps the last of two
 * equal keys, turns 1e400 into Infinity and accepts broken Unicode, so two
 * programs could read one message differently. Here each of those is refused.
 */
import { scan } from './scan.ts';

export interface JsonLimits {
  /** UTF-16 code units, as `String.length` counts them. */
  readonly maxLength: number;
  /** How many objects and lists may be open at once. */
  readonly maxDepth: number;
}

export type JsonProblem = 'too-long' | 'not-json' | 'too-deep' | 'duplicate-key' | 'number-out-of-range' | 'broken-unicode';

export type JsonResult = { readonly ok: true; readonly value: unknown } | { readonly ok: false; readonly problem: JsonProblem };

/** The value `JSON.parse` gives, or the one problem found. The problem never quotes the input. */
export function parseJson(text: string, limits: JsonLimits): JsonResult {
  // Written so that a limit that is not a number refuses everything.
  if (!(text.length <= limits.maxLength)) return { ok: false, problem: 'too-long' };
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { ok: false, problem: 'not-json' };
  }
  const problem = scan(text, limits.maxDepth);
  return problem === null ? { ok: true, value } : { ok: false, problem };
}
