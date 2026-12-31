/** For a command that asks nothing, and has to end what it started: Ctrl+C, or the system ends this program. */
export function interruptedBy(host: Pick<NodeJS.Process, 'on'>): AbortSignal {
  const stop = new AbortController();
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) {
    host.on(signal, () => {
      stop.abort();
    });
  }
  return stop.signal;
}
