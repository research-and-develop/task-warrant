/**
 * A schema turns an unknown value into a typed one, or says what is wrong, and
 * describes itself as JSON Schema. The type always comes from a check that ran.
 */
export interface Schema<T> {
  readonly jsonSchema: JsonSchema;
  /** `path` is where the value sits, such as `arguments.mount`; empty for the whole value. */
  parse(value: unknown, path?: string): Parsed<T>;
}

export type Parsed<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly problems: readonly Problem[] };

/** Safe to show the sender: names only what the schema declares, never what was received. */
export interface Problem {
  readonly path: string;
  readonly expected: string;
}

export type JsonSchema = Readonly<Record<string, unknown>>;

export type TypeOf<S> = S extends Schema<infer T> ? T : never;

export const valid = <T>(value: T): Parsed<T> => ({ ok: true, value });

export const invalid = (path: string, expected: string): { readonly ok: false; readonly problems: readonly Problem[] } => ({
  ok: false,
  problems: [{ path, expected }],
});
