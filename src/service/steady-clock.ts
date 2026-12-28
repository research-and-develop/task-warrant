/**
 * Time that never goes back: a corrected clock must not revive a session that
 * has ended. A broken value is passed on, and every check then refuses.
 */
export function steadyClock(now: () => number): () => number {
  let latest = Number.NEGATIVE_INFINITY;
  return () => {
    const time = now();
    if (!Number.isFinite(time)) return Number.NaN;
    latest = Math.max(latest, time);
    return latest;
  };
}
