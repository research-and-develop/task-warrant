/** A folder for one test, both ends of its pipe, and nothing left behind. */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { TestContext } from 'node:test';

import { type ChannelEvents, connect, type Connected, createFolder, type DataFolder, identityOf, listen, type Visitor } from '../../../src/local/index.ts';

export const ON_WINDOWS = process.platform === 'win32';

/** Removed when all tests of the file are over: Windows doesn't let go of a folder while a service still uses it. */
export function temporaryFolder(): DataFolder {
  const outer = mkdtempSync(path.join(tmpdir(), 'tw-'));
  process.setMaxListeners(0).once('exit', () => { rmSync(outer, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }); });
  return createFolder(path.join(outer, 'data'));
}

/** A service that repeats what it hears, with the name of whoever said it. */
export async function echo(t: Pick<TestContext, 'after'>, folder: DataFolder) {
  const visitors: (Visitor & { closed: boolean })[] = [];
  const listener = await listen(folder, (visitor) => {
    const seen = { ...visitor, closed: false };
    visitors.push(seen);
    return {
      bytes: (chunk) => void visitor.channel.write(Buffer.from(`${visitor.identity}:${Buffer.from(chunk).toString()}`)).catch(() => {}),
      closed: () => { seen.closed = true; },
    };
  });
  t.after(() => listener.close());
  return { visitors, listener };
}

export interface Caller {
  readonly result: Connected;
  readonly events: { text: string; closed: number };
  /** Says something and waits for the answer; `null` when the connection closes first. */
  ask(text: string): Promise<string | null>;
}

export async function call(folder: DataFolder | null, identity = identityOf('a'), limitMs?: number): Promise<Caller> {
  const events = { text: '', closed: 0 };
  let wake = () => {};
  const handlers: ChannelEvents = {
    bytes: (chunk) => { events.text += Buffer.from(chunk).toString(); wake(); },
    closed: () => { events.closed += 1; wake(); },
  };
  const result = await connect(folder, identity, handlers, limitMs);
  return {
    result,
    events,
    async ask(text) {
      if (!result.ok) return null;
      const changed = new Promise<void>((resolve) => { wake = resolve; });
      events.text = '';
      result.channel.write(Buffer.from(text)).catch(() => {});
      if (events.closed === 0) await changed;
      return events.text === '' ? null : events.text;
    },
  };
}

/** Until it is true, for at most five seconds. */
export async function until(isSo: () => boolean): Promise<void> {
  // Long, because all tests together can keep a computer busy.
  const giveUp = performance.now() + 20_000;
  while (!isSo() && performance.now() < giveUp) await new Promise((resolve) => setTimeout(resolve, 5));
  if (!isSo()) throw new Error('it never happened');
}
