/** The agent's side of a service in another process. It outlives the service: when that is back, the next call finds it. */
import type { AgentSide, NotReached, NotReachedReason, Unknown } from '../core/jobs/agent-side.ts';
import { type Clock, WAIT_MS } from '../core/jobs/waiting.ts';
import { agentAnswers, type AnswerOf } from './agent-answers.ts';
import { type Connect, Conversation, type NotConnected, type Patience } from './conversation.ts';
import { MAX_LINE_BYTES } from './format.ts';

export interface AgentEnd extends AgentSide {
  close(): void;
}

const ANSWER_MS = 5_000;
const NOT_RUNNING: NotReached = { status: 'unavailable', reason: 'not_running' };
const UNKNOWN: Unknown = { status: 'unknown' };

/** Room for the words around the input. */
const MAX_INPUT_BYTES = MAX_LINE_BYTES - 1_024;
const TOO_LARGE = { status: 'invalid', problems: [{ path: '', expected: 'a smaller input' }] } as const;

export function createAgentEnd(connect: Connect, clock: Clock): AgentEnd {
  let talk: Conversation | null = null;
  let opening: Promise<Conversation | NotReachedReason> | null = null;
  let isClosed = false;

  /** One connection for all calls, made when one needs it. */
  function conversation(): Promise<Conversation | NotReachedReason> {
    if (talk !== null && !talk.isOver) return Promise.resolve(talk);
    opening ??= open().finally(() => {
      opening = null;
    });
    return opening;
  }

  async function open(): Promise<Conversation | NotReachedReason> {
    let opened: Conversation | NotConnected;
    try {
      opened = await Conversation.open(connect, clock);
    } catch {
      // Such as a folder that others can read. The commands of the operator say what is wrong with it.
      return 'not_accepted';
    }
    // An agent can do the same about both: tell the user.
    if (typeof opened === 'string') return opened === 'no_answer' ? 'not_running' : opened;
    const outcome = await opened.greet();
    if (outcome === 'ok' && !isClosed) {
      talk = opened;
      return opened;
    }
    opened.close();
    return outcome === 'ok' ? 'not_running' : outcome;
  }

  /** `lost`: what to say when it was asked and no usable answer came. */
  async function ask<C extends keyof AgentSide, L>(call: C, input: unknown, patience: Patience, lost: L): Promise<AnswerOf<C> | NotReached | typeof TOO_LARGE | L> {
    if (Buffer.byteLength(JSON.stringify(input ?? null)) > MAX_INPUT_BYTES) return TOO_LARGE;
    const reached = await conversation();
    if (typeof reached === 'string') return { status: 'unavailable', reason: reached };
    const answer = await reached.ask(call, input, patience);
    const checked = answer === null ? null : agentAnswers[call].parse(answer);
    return checked?.ok === true ? checked.value : lost;
  }

  const soon = { ms: ANSWER_MS };
  return {
    operations: (input) => ask('operations', input, soon, NOT_RUNNING),
    plan: (input) => ask('plan', input, soon, NOT_RUNNING),
    run: (input) => ask('run', input, soon, UNKNOWN),
    status: (input, waiter) => ask('status', input, { ms: WAIT_MS + ANSWER_MS, signal: waiter }, NOT_RUNNING),
    cancel: (input) => ask('cancel', input, soon, UNKNOWN),
    close() {
      isClosed = true;
      talk?.close();
    },
  };
}
