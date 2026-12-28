/** When a permission ends: milliseconds since 1970 in UTC, or 'never', which has to be written out. */
export type End = number | 'never';

/**
 * Asks "is it still running?", never "has it ended?": a missing or broken end,
 * or a broken clock, then answers no. The end itself is already too late.
 */
export function isRunning(end: End, now: number): boolean {
  if (!Number.isFinite(now)) return false;
  return end === 'never' || (Number.isFinite(end) && now < end);
}

export const endsBefore = (a: End, b: End): boolean => a !== 'never' && (b === 'never' || a < b);

export const earlierEnd = (a: End, b: End): End => (endsBefore(b, a) ? b : a);
