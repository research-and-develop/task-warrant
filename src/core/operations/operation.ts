import type { Schema, UnknownRecord } from '../../kit/schema/index.ts';

/**
 * One thing a client can ask for: a file in this folder that describes it. How
 * it is carried out on a target is the broker's side and never belongs here.
 */
export interface Operation {
  readonly name: string;
  readonly arguments: Schema<UnknownRecord>;
  /** The result a client may see, or null when the target's answer doesn't fit the contract or the arguments. */
  readonly checkResult: (args: UnknownRecord, answer: unknown) => UnknownRecord | null;
}
