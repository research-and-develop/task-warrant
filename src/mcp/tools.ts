/**
 * The five tools an agent gets, over the agent's side of the service. There is no tool to
 * open, unlock or approve, and none may be added. Public: contracts/v1/mcp.md.
 */
import type { AgentSide } from '../core/jobs/agent-side.ts';
import { jobInput, noInput, planInput } from '../core/jobs/client-side.ts';
import { requestSchema } from '../core/policy/request.ts';
import type { Schema, UnknownRecord } from '../kit/schema/index.ts';
import type { Tool, ToolAnnotations } from './protocol/index.ts';

export const INSTRUCTIONS = [
  'TaskWarrant runs named operations on named targets for you, as far as an operator has allowed it. You never see a credential.',
  'Order of work: twarrant_operations_list shows what you may do; twarrant_jobs_plan checks one request; twarrant_jobs_run starts it; twarrant_jobs_status gives the result.',
  'Every answer has a "status". "locked" means that no session is open and "denied" that this is not allowed: only the operator can change that, so tell the user instead of trying again.',
  '"unavailable" means that nothing was done, and "reason" says why. "not_running": the user has to start twarrantd. "not_accepted": this agent has no valid key; the user can make one with twarrant clients. "version": only part of TaskWarrant was updated; the user has to restart twarrantd and this agent. "too_many": wait a few seconds. "not_recorded": tell the user.',
].join('\n');

const READS: ToolAnnotations = { readOnlyHint: true };
/** Reaches only a job this client started. */
const UNDOES: ToolAnnotations = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };
/** One tool starts every operation, also those that will change something. So it promises nothing. */
const MAY_CHANGE: ToolAnnotations = {};

type Answer = { readonly status: string };

export function createTools(service: AgentSide): readonly Tool[] {
  return [
    tool({
      name: 'twarrant_operations_list',
      title: 'List allowed operations',
      description: 'Lists the operations you may run now, with their targets, the argument values you are allowed to use and the JSON Schema of the arguments. Start here.',
      input: noInput,
      annotations: READS,
      call: (args) => service.operations(args),
    }),
    tool({
      name: 'twarrant_jobs_plan',
      title: 'Plan a job',
      description:
        'Checks one operation on one target without doing anything. "planned" gives a plan_id for twarrant_jobs_run, valid until expires_at. "denied" means not allowed; it never says why. "invalid" lists what to correct.',
      input: requestSchema,
      annotations: READS,
      call: (args) => service.plan(args),
    }),
    tool({
      name: 'twarrant_jobs_run',
      title: 'Run a plan',
      description:
        'Starts the job of a plan and returns its job_id at once; read the result with twarrant_jobs_status. A plan runs once: calling this again with the same plan_id returns the same job, so it is safe to repeat. "busy" means that too many of your jobs are running: wait for one to end, then use the same plan again. "unknown" means that the connection was lost and the job may be running: call this again with the same plan_id; if that gives no job either, whatever it says, nobody can tell, so ask the user before you plan it again.',
      input: planInput,
      annotations: MAY_CHANGE,
      call: (args) => service.run(args),
    }),
    tool({
      name: 'twarrant_jobs_status',
      title: 'Wait for a job',
      description:
        'Returns a job. While it runs, this waits up to ten seconds for it to end; if it is still "running" or "cancelling" after that, call again. "succeeded" has the result, "failed" a code. After "cancelled" or the code "timed_out" the target may still be at work.',
      input: jobInput,
      annotations: READS,
      call: (args, signal) => service.status(args, signal),
    }),
    tool({
      name: 'twarrant_jobs_cancel',
      title: 'Cancel a job',
      description: 'Tells a running job to stop. "cancelling" means that it was told but has not confirmed yet: read the end with twarrant_jobs_status. A job that has ended does not change.',
      input: jobInput,
      annotations: UNDOES,
      call: (args) => service.cancel(args),
    }),
  ];
}

interface Definition extends Pick<Tool, 'name' | 'title' | 'description' | 'annotations'> {
  readonly input: Schema<unknown>;
  readonly call: (args: UnknownRecord, signal: AbortSignal) => Promise<Answer>;
}

/** The input is only described here. The service checks it, so that there is one check and not two. */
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
