import { either, list, literal, object, record, type Schema, string, type TypeOf } from '../../kit/schema/index.ts';
import { SCRIPT_NAME } from '../scripts/header.ts';
import { MAX_SERVERS } from '../servers/server.ts';

export const targetSchema = string({
  maxLength: 63,
  pattern: '^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$',
  description: 'the name of a target such as web-01, in lowercase letters, digits, "." and "-"',
});

export const scriptNameSchema = string({ maxLength: 64, pattern: SCRIPT_NAME.source, description: 'the name of a script such as disk-report' });

/** What is decided: one script on one target. Its arguments are checked later, by the script it names. */
export const requestSchema = object({ script: scriptNameSchema, target: targetSchema, arguments: record() });

export type Request = TypeOf<typeof requestSchema>;

/** Every target where the script can run at that moment. */
const ALL = 'all';
const names = list(targetSchema, { maxItems: MAX_SERVERS });
const NAMES = `"${ALL}", or a list of 1 to ${MAX_SERVERS} different names of targets`;
const targetsSchema: Schema<typeof ALL | readonly string[]> = {
  jsonSchema: { description: NAMES, anyOf: [literal(ALL).jsonSchema, { ...names.jsonSchema, minItems: 1, uniqueItems: true }] },
  parse(value, path = '') {
    if (!Array.isArray(value)) return value === ALL ? { ok: true, value } : { ok: false, problems: [{ path, expected: NAMES }] };
    const parsed = names.parse(value, path);
    return parsed.ok && (parsed.value.length === 0 || new Set(parsed.value).size < parsed.value.length) ? { ok: false, problems: [{ path, expected: NAMES }] } : parsed;
  },
};

/** The same for several targets. Each of them is decided by itself. */
const groupRequestSchema = object({ script: scriptNameSchema, targets: targetsSchema, arguments: record() });

export type GroupRequest = TypeOf<typeof groupRequestSchema>;

/** What a client sends to plan something. */
export const planSchema: Schema<Request | GroupRequest> = either(requestSchema, groupRequestSchema);
