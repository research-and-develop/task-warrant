import { invalid, type Problem, type Schema, valid } from './schema.ts';

export function list<T>(item: Schema<T>, { maxItems }: { readonly maxItems: number }): Schema<readonly T[]> {
  return {
    jsonSchema: { type: 'array', items: item.jsonSchema, maxItems },
    parse(value, path = '') {
      if (!Array.isArray(value) || !(value.length <= maxItems)) return invalid(path, `a list of at most ${maxItems} items`);
      const items: T[] = [];
      const problems: Problem[] = [];
      for (const [index, entry] of value.entries()) {
        const parsed = item.parse(entry, `${path}[${index}]`);
        if (parsed.ok) items.push(parsed.value);
        else problems.push(...parsed.problems);
      }
      return problems.length === 0 ? valid(Object.freeze(items)) : { ok: false, problems };
    },
  };
}
