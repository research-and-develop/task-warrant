import { invalid, type Schema, valid } from './schema.ts';

interface StringRule {
  /** Unicode code points, as JSON Schema counts them. */
  readonly maxLength: number;
  /** Source of a regular expression with the `u` flag. Anchor it with ^ and $. */
  readonly pattern: string;
  /** What the pattern means, for the person or agent who got it wrong. */
  readonly description: string;
}

export function string({ maxLength, pattern, description }: StringRule): Schema<string> {
  const regex = new RegExp(pattern, 'u');
  const expected = `${description}, at most ${maxLength} characters`;
  // The cheap length test comes first, so a huge string is never split or matched.
  const fits = (value: string) => value.length <= 2 * maxLength && [...value].length <= maxLength;
  return {
    jsonSchema: { type: 'string', maxLength, pattern, description },
    parse: (value, path = '') =>
      typeof value === 'string' && fits(value) && value.isWellFormed() && regex.test(value) ? valid(value) : invalid(path, expected),
  };
}

/** A whole number that survives JSON exactly. */
export function integer({ min, max = Number.MAX_SAFE_INTEGER }: { readonly min: number; readonly max?: number }): Schema<number> {
  return {
    jsonSchema: { type: 'integer', minimum: min, maximum: max },
    parse: (value, path = '') =>
      typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max
        ? valid(value + 0) // -0 becomes 0
        : invalid(path, `a whole number from ${min} to ${max}`),
  };
}

/** One of a few texts. */
export function oneOf<const T extends string>(...texts: readonly T[]): Schema<T> {
  return {
    jsonSchema: { enum: texts },
    parse(value, path = '') {
      const found = texts.find((text) => text === value);
      return found === undefined ? invalid(path, `one of ${texts.join(', ')}`) : valid(found);
    },
  };
}

export function literal<const T extends string | number | boolean | null>(only: T): Schema<T> {
  return {
    jsonSchema: { const: only },
    parse: (value, path = '') => (value === only ? valid(only) : invalid(path, JSON.stringify(only))),
  };
}
