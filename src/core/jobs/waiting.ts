import type { AgentSide, Waiter } from './agent-side.ts';
import type { ClientSide, StatusAnswer } from './client-side.ts';

export interface Clock {
  /** Milliseconds that never go back. */
  now(): number;
  /** Calls `run` once after `ms`. The returned function cancels that. */
  after(ms: number, run: () => void): () => void;
}

/** Less than the minute after which some clients give up. */
export const WAIT_MS = 45_000;
const ASK_AGAIN_MS = 100;

/** A client's object as an agent sees it, when both are in the same process as the waiting. */
export const waitingSide = (client: ClientSide, clock: Clock): AgentSide => ({
  scripts: async (input) => client.scripts(input),
  plan: async (input) => client.plan(input),
  run: async (input) => client.run(input),
  status: (input, waiter) => untilEnded(() => client.status(input), waiter, clock),
  cancel: async (input) => client.cancel(input),
});

const hasEnded = ({ status }: StatusAnswer): boolean => status !== 'running' && status !== 'cancelling' && status !== 'waiting';

/** Asks again until it has ended, the time is up or nobody waits any more. */
async function untilEnded(ask: () => StatusAnswer, waiter: Waiter, clock: Clock): Promise<StatusAnswer> {
  const giveUp = clock.now() + WAIT_MS;
  let answer = ask();
  while (!hasEnded(answer) && !waiter.aborted && clock.now() < giveUp) {
    await pause(ASK_AGAIN_MS, waiter, clock);
    if (!waiter.aborted) answer = ask();
  }
  return answer;
}

function pause(ms: number, waiter: Waiter, clock: Clock): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      cancel();
      waiter.removeEventListener('abort', done);
      resolve();
    };
    const cancel = clock.after(ms, done);
    waiter.addEventListener('abort', done, { once: true });
  });
}
