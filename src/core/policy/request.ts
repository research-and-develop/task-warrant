import { object, record, string, type TypeOf } from '../../kit/schema/index.ts';
import { SCRIPT_NAME } from '../scripts/header.ts';

export const targetSchema = string({
  maxLength: 63,
  pattern: '^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$',
  description: 'the name of a target such as web-01, in lowercase letters, digits, "." and "-"',
});

export const scriptNameSchema = string({ maxLength: 64, pattern: SCRIPT_NAME.source, description: 'the name of a script such as disk-report' });

/** What a client sends. Its arguments are checked later, by the script it names. */
export const requestSchema = object({ script: scriptNameSchema, target: targetSchema, arguments: record() });

export type Request = TypeOf<typeof requestSchema>;
