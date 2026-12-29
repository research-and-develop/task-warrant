/** What the page may ask for. Each answer is a plain object for its script, and says no more than the page may know. */
export type Call = (body: unknown) => Promise<object>;

/** By path, such as `/number`. Whoever starts the listener says what each one does. */
export type Calls = ReadonlyMap<string, Call>;

/** The body is not what this call takes. */
export class NotUnderstood extends Error {}
