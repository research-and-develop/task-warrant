/** Something the person at the terminal can put right. The text may name a path they gave, never a key. */
export class LocalProblem extends Error {}

/** `ENOENT` and the like, or null for any other error. */
export const codeOf = (error: unknown): string | null =>
  error instanceof Error && 'code' in error && typeof error.code === 'string' ? error.code : null;
