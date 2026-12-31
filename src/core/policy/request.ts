import { object, record, string, type TypeOf } from '../../kit/schema/index.ts';

export const targetSchema = string({
  maxLength: 63,
  pattern: '^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$',
  description: 'the name of a target such as web-01, in lowercase letters, digits, "." and "-"',
});

/** What a client sends. Its arguments are checked later, by the operation it names. */
export const requestSchema = object({
  operation: string({
    maxLength: 64,
    pattern: '^[a-z][a-z0-9_]*(?:\\.[a-z][a-z0-9_]*)+$',
    description: 'the name of an operation such as host.disk_usage',
  }),
  target: targetSchema,
  arguments: record(),
});

export type Request = TypeOf<typeof requestSchema>;
