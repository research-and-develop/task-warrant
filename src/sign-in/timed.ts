import type { SignInParts } from './parts.ts';

/** Resolves at this moment, by the time that passes. */
export const waitUntil = (elapsed: number, clock: Pick<SignInParts['clock'], 'after' | 'elapsed'>): Promise<void> =>
  new Promise((resolve) => void clock.after(Math.max(0, Math.ceil(elapsed - clock.elapsed())), resolve));

/** What a promise gives, or `waiting` when it takes longer. The promise goes on, so somebody can ask again. */
export async function within<T>(promise: Promise<T>, ms: number, clock: Pick<SignInParts['clock'], 'after'>): Promise<T | 'waiting'> {
  const { promise: late, resolve } = Promise.withResolvers<'waiting'>();
  const cancel = clock.after(ms, () => {
    resolve('waiting');
  });
  try {
    return await Promise.race([promise, late]);
  } finally {
    cancel();
  }
}
