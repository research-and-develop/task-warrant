/** What a new version of a script can do that the trusted one couldn't. Said before its lines, because it is easy to miss there. */
import type { Argument, Header } from './header.ts';

export interface WhatChanged {
  /** It gets these now too. */
  readonly secrets: readonly string[];
  /** What it changes now, although it only read before, or changed something else. */
  readonly changes: string | null;
  /** New ones, and those that allow something else now. */
  readonly args: readonly Argument[];
}

export function whatChanged(before: Header, now: Header): WhatChanged {
  return {
    secrets: now.secrets.filter((name) => !before.secrets.includes(name)),
    changes: now.changes === before.changes ? null : now.changes,
    args: now.args.filter((argument) => !before.args.some((other) => isSame(other, argument))),
  };
}

const isSame = (one: Argument, other: Argument): boolean => JSON.stringify(one) === JSON.stringify(other);
