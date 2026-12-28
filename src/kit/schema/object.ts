import { invalid, type JsonSchema, type Problem, type Schema, type TypeOf, valid } from './schema.ts';

export type UnknownRecord = Readonly<Record<string, unknown>>;

type Fields = Readonly<Record<string, Schema<unknown>>>;

type ObjectOf<F extends Fields> = { readonly [K in keyof F]: TypeOf<F[K]> };

/** An object with exactly these fields. All are required, and an unknown one is refused, never dropped. */
export function object<const F extends Fields>(fields: F): Schema<ObjectOf<F>> {
  const names = Object.keys(fields);
  return {
    jsonSchema: {
      type: 'object',
      properties: Object.fromEntries(Object.entries(fields).map(([name, field]): [string, JsonSchema] => [name, field.jsonSchema])),
      required: names,
      additionalProperties: false,
    },
    parse(value, path = '') {
      const expected = `an object with only these fields: ${names.join(', ')}`;
      if (!isRecord(value)) return invalid(path, expected);
      const entries: [string, unknown][] = [];
      const problems: Problem[] = [];
      // The unknown name comes from the sender, so it is not repeated.
      if (Reflect.ownKeys(value).some((key) => !Object.hasOwn(fields, key))) problems.push({ path, expected });
      for (const [name, field] of Object.entries(fields)) {
        const at = path === '' ? name : `${path}.${name}`;
        const parsed = Object.hasOwn(value, name) ? field.parse(value[name], at) : invalid(at, 'a value: the field is required');
        if (parsed.ok) entries.push([name, parsed.value]);
        else problems.push(...parsed.problems);
      }
      const result: unknown = Object.freeze(Object.fromEntries(entries));
      return problems.length === 0 && hasAll(result, fields) ? valid(result) : { ok: false, problems };
    },
  };
}

/** An object whose fields somebody else will check. */
export function record(): Schema<UnknownRecord> {
  return {
    jsonSchema: { type: 'object' },
    parse: (value, path = '') => (isRecord(value) ? valid(Object.freeze({ ...value })) : invalid(path, 'an object')),
  };
}

/** An object with any names, whose values are all of one kind. */
export function dictionary<T>(item: Schema<T>): Schema<Readonly<Record<string, T>>> {
  return {
    jsonSchema: { type: 'object', additionalProperties: item.jsonSchema },
    parse(value, path = '') {
      if (!isRecord(value)) return invalid(path, 'an object');
      const entries: [string, T][] = [];
      const problems: Problem[] = [];
      for (const [name, entry] of Object.entries(value)) {
        // The name comes from the sender, so it is not repeated.
        const parsed = item.parse(entry, `${path}.*`);
        if (parsed.ok) entries.push([name, parsed.value]);
        else problems.push(...parsed.problems);
      }
      return problems.length === 0 ? valid(Object.freeze(Object.fromEntries(entries))) : { ok: false, problems };
    },
  };
}

/** A plain object: not a list, not null, not an instance of a class. */
function isRecord(value: unknown): value is UnknownRecord {
  if (typeof value !== 'object' || value === null) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/** Only for the object built above, whose values came out of these same fields. */
function hasAll<F extends Fields>(value: unknown, fields: F): value is ObjectOf<F> {
  return isRecord(value) && Object.keys(fields).every((name) => Object.hasOwn(value, name));
}
