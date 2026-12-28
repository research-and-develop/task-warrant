import type { UnknownRecord } from '../../kit/schema/index.ts';
import { type End, isRunning } from './end.ts';

/** A grant for one client in one environment, until its end. */
export interface Warrant {
  readonly id: string;
  readonly client: string;
  readonly environment: string;
  readonly end: End;
  readonly allows: readonly Allowance[];
}

/** One operation on named targets. Each stands alone: a request is never covered by two together. */
export interface Allowance {
  readonly operation: string;
  readonly targets: readonly string[];
  /** For every argument of the operation, the values that are allowed. */
  readonly arguments: Readonly<Record<string, readonly string[]>>;
}

export interface Grant {
  readonly warrant: Warrant;
  readonly allowance: Allowance;
}

/** Everything one client may do in one environment right now. */
export const currentGrants = (warrants: readonly Warrant[], client: string, environment: string, now: number): readonly Grant[] =>
  warrants
    .filter((warrant) => warrant.client === client && warrant.environment === environment && isRunning(warrant.end, now))
    .flatMap((warrant) => warrant.allows.map((allowance) => ({ warrant, allowance })));

/**
 * Every argument needs a list that contains it, and every list an argument: a
 * misspelled restriction then refuses the request instead of being ignored.
 */
export function coversArguments(allowance: Allowance, args: UnknownRecord): boolean {
  const names = Object.keys(args);
  return (
    names.length === Object.keys(allowance.arguments).length &&
    names.every((name) => Object.hasOwn(allowance.arguments, name) && allowance.arguments[name]?.some((value) => value === args[name]) === true)
  );
}
