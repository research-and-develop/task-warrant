import { invalid, type JsonSchema, type Schema } from './schema.ts';

/** Several kinds of object, told apart by the text in one field. Each kind checks that field itself, as a literal. */
export function choice<T>(field: string, kinds: Readonly<Record<string, Schema<T>>>): Schema<T> {
  const names = Object.keys(kinds);
  const expected = `one of ${names.join(', ')}`;
  return {
    jsonSchema: { oneOf: Object.values(kinds).map((kind): JsonSchema => kind.jsonSchema) },
    parse(value, path = '') {
      const name: unknown = typeof value === 'object' && value !== null ? Object.getOwnPropertyDescriptor(value, field)?.value : undefined;
      const kind = typeof name === 'string' && Object.hasOwn(kinds, name) ? kinds[name] : undefined;
      return kind === undefined ? invalid(path === '' ? field : `${path}.${field}`, expected) : kind.parse(value, path);
    },
  };
}
