import { type Schema, valid } from './schema.ts';

/** A value that somebody else will check. It must be there. */
export const anything = (): Schema<unknown> => ({ jsonSchema: {}, parse: (value) => valid(value) });
