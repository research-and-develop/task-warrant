import type { Demo } from '../demo/index.ts';
import { LineReader, McpServer, Outbox } from '../mcp/protocol/index.ts';
import { type Clock, createTools, INSTRUCTIONS } from '../mcp/tools.ts';
import { packageVersion } from './package-version.ts';
import type { Stdio } from './stdio.ts';

const MAX_LINE_BYTES = 256 * 1024;
const MAX_UNREAD_BYTES = 8 * 1024 * 1024;
const LIMITS = { pace: { burst: 50, perSecond: 10 }, callsInProgress: 32 };
/** How long the last answers may take to get out. */
const LAST_WORDS_MS = 1_000;

const steady: Clock = {
  now: () => performance.now(),
  after(ms, run) {
    const timer = setTimeout(run, ms);
    return () => {
      clearTimeout(timer);
    };
  },
};

export type Why = 'client-gone' | 'unexpected';

/**
 * Serves one MCP client until it goes, then locks. That is right only for an
 * environment that belongs to this one client, as the demo does.
 */
export async function serveMcp({ client, operator }: Pick<Demo, 'client' | 'operator'>, stdio: Stdio, clock: Clock = steady): Promise<Why> {
  const { server, outbox, ended, failed } = connect(client, stdio, clock);
  const why = await ended;
  server.close();
  stdio.stopReading();
  await operator.lock();
  if (!(await within(LAST_WORDS_MS, outbox.idle()))) stdio.kill();
  // Something can also go wrong while it ends.
  return failed() ? 'unexpected' : why;
}

function connect(client: Demo['client'], stdio: Stdio, clock: Clock) {
  const { promise: ended, resolve: end } = Promise.withResolvers<Why>();
  const clientGone = () => {
    end('client-gone');
  };
  const unexpected = () => {
    end('unexpected');
  };
  const outbox = new Outbox({ write: (bytes) => stdio.write(bytes), maxWaitingBytes: MAX_UNREAD_BYTES, onGone: clientGone });
  const server = new McpServer({
    name: 'taskwarrant',
    version: packageVersion(),
    instructions: INSTRUCTIONS,
    tools: createTools(client, clock),
    limits: LIMITS,
    now: () => clock.now(),
    send: (line) => {
      outbox.send(line);
    },
    onUnexpected: unexpected,
  });
  const lines = new LineReader(MAX_LINE_BYTES, (line) => {
    server.receive(line);
  });
  let uncaught = false;
  stdio.onUncaught(() => {
    // Once more, while it is already ending: not even that works any more.
    if (uncaught) stdio.kill();
    uncaught = true;
    unexpected();
  });
  stdio.read((bytes) => {
    lines.push(bytes);
  }, clientGone);
  return { server, outbox, ended, failed: () => uncaught };
}

/** Whether `work` was done in time. */
function within(ms: number, work: Promise<void>): Promise<boolean> {
  return new Promise((resolve) => {
    const cancel = steady.after(ms, () => {
      resolve(false);
    });
    void work.then(() => {
      cancel();
      resolve(true);
    });
  });
}
