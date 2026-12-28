/** Synthetic targets: fixed numbers, no network, no process, no file. */
import type { Adapter } from '../broker/adapter.ts';
import { diskUsage } from '../core/operations/disk-usage.ts';

export const demoDiskUsage = (now: () => number): Adapter => ({
  operation: diskUsage,
  run({ target, arguments: args }, signal) {
    switch (target) {
      case 'web-01':
        return Promise.resolve({
          mount: args['mount'],
          total_bytes: 64_000_000_000,
          available_bytes: 41_500_000_000,
          measured_at: new Date(now()).toISOString(),
        });
      case 'slow-01':
        return untilStopped(signal);
      default:
        // Looks like a real error that quotes a credential. It must never reach a client.
        return Promise.reject(new Error('login failed for backup:synthetic-password-1 at 192.0.2.10'));
    }
  },
});

const untilStopped = (signal: AbortSignal): Promise<never> =>
  new Promise((_, reject) => {
    signal.addEventListener('abort', () => {
      reject(new Error('stopped'));
    }, { once: true });
  });
