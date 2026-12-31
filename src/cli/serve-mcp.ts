import type { AgentSide } from '../core/jobs/agent-side.ts';
import type { Clock } from '../core/jobs/waiting.ts';
import { McpServer } from '../mcp/protocol/index.ts';
import { createTools } from '../mcp/tools.ts';
import { LineReader, Outbox } from '../wire/index.ts';
import { systemClock } from './clock.ts';
import { packageVersion } from './package-version.ts';
import type { Stdio } from './stdio.ts';

const MAX_LINE_BYTES = 256 * 1024;
const MAX_UNREAD_BYTES = 8 * 1024 * 1024;
const LIMITS = { pace: { burst: 50, perSecond: 10 }, callsInProgress: 32 };
/** How long the last answers may take to get out. */
const LAST_WORDS_MS = 1_000;

export type Why = 'client-gone' | 'unexpected';

export interface Served {
  readonly agent: AgentSide;
  /** What the agent is told first. */
  readonly instructions: string;
  /** The client is gone. Only an environment of its own may be locked here. */
  leave(): Promise<unknown>;
}

/** Serves one MCP client until it goes. */
export async function serveMcp({ agent, instructions, leave }: Served, stdio: Stdio, clock: Clock = systemClock): Promise<Why> {
  const { server, outbox, ended, failed } = connect({ agent, instructions }, stdio, clock);
  const why = await ended;
  server.close();
  stdio.stopReading();
  await leave();
  if (!(await within(LAST_WORDS_MS, outbox.idle()))) stdio.kill();
  // Something can also go wrong while it ends.
  return failed() ? 'unexpected' : why;
}

function connect({ agent, instructions }: Pick<Served, 'agent' | 'instructions'>, stdio: Stdio, clock: Clock) {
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
    instructions,
    tools: createTools(agent),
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
    const cancel = systemClock.after(ms, () => {
      resolve(false);
    });
    void work.then(() => {
      cancel();
      resolve(true);
    });
  });
}
