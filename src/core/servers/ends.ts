/** Until when a secret works. A note of the operator: it warns them, and stops nothing. */
import { dayAfter, daysBetween, isDay } from '../../kit/time/index.ts';

/** The last day on which it works, or `never`. Null: nobody said it yet. */
export type Ends = string | null;

export const NEVER = 'never';
/** So many days before, an unlock begins to speak of it. */
export const SOON = 14;

export const isEnds = (text: string): boolean => text === NEVER || isDay(text);

/** `never`, a day, or `90d` from today. `past`: such a day is over, so it must be a mistake. */
export function readEnds(text: string, today: string): { readonly ends: string } | 'bad' | 'past' {
  const given = text.trim();
  const [, days] = /^(\d{1,5})d$/.exec(given) ?? [];
  const ends = days === undefined ? given : (dayAfter(today, Number(days)) ?? '');
  if (!isEnds(ends)) return 'bad';
  return ends !== NEVER && daysBetween(today, ends) < 0 ? 'past' : { ends };
}

/** Null: it has no end, or nobody said one. */
export const daysLeft = (ends: Ends, today: string): number | null => (ends === null || ends === NEVER ? null : daysBetween(today, ends));

export interface Ending {
  readonly secret: string;
  readonly ends: string;
  readonly servers: readonly string[];
}

export interface WithEnds {
  readonly name: string;
  readonly ends: Readonly<Record<string, Ends>>;
}

/** The same secret with the same end is one, on however many servers. The first to end comes first. */
export function endingIn(servers: readonly WithEnds[], isWanted: (ends: string) => boolean): readonly Ending[] {
  const all = servers.flatMap(({ name, ends }) => Object.entries(ends).flatMap(([secret, end]) => (end !== null && end !== NEVER && isWanted(end) ? [{ name, secret, ends: end }] : [])));
  return [...Map.groupBy(all, ({ secret, ends }) => `${ends} ${secret}`)]
    .sort(([one], [other]) => (one < other ? -1 : 1))
    .flatMap(([, [first, ...more]]) => (first === undefined ? [] : [{ secret: first.secret, ends: first.ends, servers: [first, ...more].map(({ name }) => name) }]));
}

export const isSoon = (today: string) => (ends: string): boolean => daysBetween(today, ends) <= SOON;
