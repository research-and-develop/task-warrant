/**
 * The five tools an agent gets, over one client's object. There is no tool to
 * open, unlock or approve, and none may be added. Public: contracts/v1/mcp.md.
 */
import { type ClientSide, jobInput, noInput, planInput } from '../core/jobs/client-side.ts';
import { requestSchema } from '../core/policy/request.ts';
import type { Schema, UnknownRecord } from '../kit/schema/index.ts';
import type { Tool, ToolAnnotations } from './protocol/index.ts';

export interface Clock {
  /** Milliseconds that never go back. */
  now(): number;
  /** Calls `run` once after `ms`. The returned function cancels that. */
  after(ms: number, run: () => void): () => void;
}

export const INSTRUCTIONS = [
  'TaskWarrant runs named operations on named targets for you, as far as an operator has allowed it. You never see a credential.',
  'Order of work: twarrant_operations_list shows what you may do; twarrant_jobs_plan checks one request; twarrant_jobs_run starts it; twarrant_jobs_status gives the result.',
  'Every answer has a "status". "locked" means that no session is open and "denied" that this is not allowed: only the operator can change that, so tell the user instead of trying again.',
].join('\n');

const WAIT_MS = 10_000;
const ASK_AGAIN_MS = 100;

const READS: ToolAnnotations = { readOnlyHint: true };
/** Reaches only a job this client started. */
const UNDOES: ToolAnnotations = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };
/** One tool starts every operation, also those that will change something. So it promises nothing. */
const MAY_CHANGE: ToolAnnotations = {};

type Answer = { readonly status: string };

export function createTools(client: ClientSide, clock: Clock): readonly Tool[] {
  return [
    tool({
      name: 'twarrant_operations_list',
      title: 'List allowed operations',
      description: 'Lists the operations you may run now, with their targets, the argument values you are allowed to use and the JSON Schema of the arguments. Start here.',
      input: noInput,
      annotations: READS,
      call: (args) => client.operations(args),
    }),
    tool({
      name: 'twarrant_jobs_plan',
      title: 'Plan a job',
      description:
        'Checks one operation on one target without doing anything. "planned" gives a plan_id for twarrant_jobs_run, valid until expires_at. "denied" means not allowed; it never says why. "invalid" lists what to correct.',
      input: requestSchema,
      annotations: READS,
      call: (args) => client.plan(args),
    }),
    tool({
      name: 'twarrant_jobs_run',
      title: 'Run a plan',
      description:
        'Starts the job of a plan and returns its job_id at once; read the result with twarrant_jobs_status. A plan runs once: calling this again with the same plan_id returns the same job, so it is safe to repeat. "busy" means that too many of your jobs are running: wait for one to end, then use the same plan again.',
      input: planInput,
      annotations: MAY_CHANGE,
      call: (args) => client.run(args),
    }),
    tool({
      name: 'twarrant_jobs_status',
      title: 'Wait for a job',
      description:
        'Returns a job. While it runs, this waits up to ten seconds for it to end; if it is still "running" or "cancelling" after that, call again. "succeeded" has the result, "failed" a code. After "cancelled" or the code "timed_out" the target may still be at work.',
      input: jobInput,
      annotations: READS,
      call: (args, signal) => untilEnded(() => client.status(args), signal, clock),
    }),
    tool({
      name: 'twarrant_jobs_cancel',
      title: 'Cancel a job',
      description: 'Tells a running job to stop. "cancelling" means that it was told but has not confirmed yet: read the end with twarrant_jobs_status. A job that has ended does not change.',
      input: jobInput,
      annotations: UNDOES,
      call: (args) => client.cancel(args),
    }),
  ];
}

interface Definition extends Pick<Tool, 'name' | 'title' | 'description' | 'annotations'> {
  readonly input: Schema<unknown>;
  readonly call: (args: UnknownRecord, signal: AbortSignal) => Answer | Promise<Answer>;
}

/** The input is only described here. The client's object checks it, so that there is one check and not two. */
const tool = ({ name, title, description, annotations, input, call }: Definition): Tool => ({
  name,
  title,
  description,
  annotations,
  inputSchema: input.jsonSchema,
  async call(args, signal) {
    const answer = await call(args, signal);
    return { answer, isError: answer.status === 'invalid' };
  },
});

const hasEnded = ({ status }: Answer): boolean => status !== 'running' && status !== 'cancelling';

/** Asks again until the job has ended, the time is up or nobody waits any more. */
async function untilEnded(ask: () => Answer | Promise<Answer>, signal: AbortSignal, clock: Clock): Promise<Answer> {
  const giveUp = clock.now() + WAIT_MS;
  let answer = await ask();
  while (!hasEnded(answer) && !signal.aborted && clock.now() < giveUp) {
    await pause(ASK_AGAIN_MS, signal, clock);
    if (!signal.aborted) answer = await ask();
  }
  return answer;
}

function pause(ms: number, signal: AbortSignal, clock: Clock): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      cancel();
      signal.removeEventListener('abort', done);
      resolve();
    };
    const cancel = clock.after(ms, done);
    signal.addEventListener('abort', done, { once: true });
  });
}
