import { type JsonSchema, type Parsed, type Schema } from './schema.ts';

/** An object of one of several forms, told apart by which fields it has. A problem is explained by the form that fits best, the first one in doubt. */
export function either<A, B>(one: Schema<A>, other: Schema<B>): Schema<A | B>;
export function either<A, B, C>(one: Schema<A>, other: Schema<B>, third: Schema<C>): Schema<A | B | C>;
export function either<T>(...forms: readonly Schema<T>[]): Schema<T> {
  return {
    jsonSchema: {
      type: 'object',
      // Described as one object: some clients refuse a tool whose input is a choice of several.
      properties: Object.assign({}, ...forms.map((form) => fieldsOf(form.jsonSchema))),
      required: Object.keys(fieldsOf(forms[0]?.jsonSchema)).filter((name) => forms.every((form) => Object.hasOwn(fieldsOf(form.jsonSchema), name))),
      additionalProperties: false,
    },
    parse(value, path) {
      const given = typeof value === 'object' && value !== null ? Object.keys(value) : [];
      let best: Parsed<T> | null = null;
      let fewest = Infinity;
      for (const form of forms) {
        const names = Object.keys(fieldsOf(form.jsonSchema));
        const wrong = names.filter((name) => !given.includes(name)).length + given.filter((name) => !names.includes(name)).length;
        if (wrong < fewest) [best, fewest] = [form.parse(value, path), wrong];
      }
      return best ?? { ok: false, problems: [] };
    },
  };
}

function fieldsOf(schema: JsonSchema | undefined): Readonly<Record<string, unknown>> {
  const fields = schema?.['properties'];
  return typeof fields === 'object' && fields !== null ? { ...fields } : {};
}
