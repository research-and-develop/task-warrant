/**
 * The time of day that never goes back and never stands still: a clock that is
 * set back must neither revive a session that has ended nor lengthen one that is
 * open. `wall` is the clock people set, `elapsed` counts the time that passes. A
 * broken value is passed on, and every check then refuses.
 */
export function steadyClock(wall: () => number, elapsed: () => number): () => number {
  let latest = Number.NEGATIVE_INFINITY;
  let moment = 0;
  return () => {
    const [time, passed] = [wall(), elapsed()];
    if (!Number.isFinite(time) || !Number.isFinite(passed)) return Number.NaN;
    latest = Math.max(time, latest + Math.max(0, passed - moment));
    moment = passed;
    return Math.floor(latest);
  };
}
