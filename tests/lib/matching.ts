/** How the contracts' fixtures compare JSON: contracts/v1/jobs.md#fixture-format. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

export type Json = null | boolean | number | string | Json[] | JsonObject;
export interface JsonObject {
  [key: string]: Json;
}
export type Saved = Map<string, Json>;

export const readFixture = <T>(name: string): T => JSON.parse(readFileSync(new URL(`../fixtures/v1/${name}.json`, import.meta.url), 'utf8')) as T;

export const isObject = (value: unknown): value is JsonObject => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Replaces `{ "$saved": name }` by the saved value. */
export function fill(value: Json, saved: Saved): Json {
  if (Array.isArray(value)) return value.map((entry) => fill(entry, saved));
  if (!isObject(value)) return value;
  if (typeof value['$saved'] === 'string') return saved.get(value['$saved']) ?? assert.fail(`nothing saved as ${value['$saved']}`);
  return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, fill(entry, saved)]));
}

/** Equal, except where `expected` has a `$rule`. */
export function assertMatches(actual: Json, expected: Json, message: string): void {
  assert.deepEqual(byRule(actual, expected), expected, message);
}

/** The actual value with each field that satisfies a `$rule` replaced by that rule, so the rest compares exactly. */
function byRule(actual: Json, expected: Json | undefined): Json {
  if (isObject(expected) && typeof expected['$rule'] === 'string') return holds(expected['$rule'], actual) ? expected : actual;
  if (isObject(expected) && isObject(actual)) return Object.fromEntries(Object.entries(actual).map(([key, value]) => [key, byRule(value, expected[key])]));
  if (Array.isArray(expected) && Array.isArray(actual)) return actual.map((value, index) => byRule(value, expected[index]));
  return actual;
}

function holds(rule: string, value: Json): boolean {
  if (rule === 'any') return true;
  if (typeof value !== 'string') return false;
  if (rule === 'id') return /^[A-Za-z0-9_-]{1,64}$/.test(value);
  return rule === 'time' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value) && new Date(value).toISOString() === value;
}
