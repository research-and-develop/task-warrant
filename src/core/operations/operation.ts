import type { Schema, UnknownRecord } from '../../kit/schema/index.ts';

/**
 * One thing a client can ask for: a file in this folder that describes it. How
 * it is carried out on a target is the broker's side and never belongs here.
 */
export interface Operation {
  readonly name: string;
  readonly arguments: Schema<UnknownRecord>;
  readonly result: Schema<UnknownRecord>;
}
