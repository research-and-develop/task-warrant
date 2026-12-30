import { randomUUID } from 'node:crypto';

import type { Runtime } from './ports.ts';

export const systemRuntime: Runtime = {
  now: () => Date.now(),
  elapsed: () => performance.now(),
  newId: () => randomUUID(),
  after(ms, run, isIdle = false) {
    const timer = setTimeout(run, ms);
    if (isIdle) timer.unref();
    return () => {
      clearTimeout(timer);
    };
  },
};
