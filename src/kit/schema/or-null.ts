import { literal } from './scalar.ts';
import type { Schema } from './schema.ts';

export const orNull = <T>(schema: Schema<T>): Schema<T | null> => ({
  jsonSchema: { anyOf: [schema.jsonSchema, { type: 'null' }] },
  parse: (value, path) => (value === null ? literal(null).parse(value, path) : schema.parse(value, path)),
});
