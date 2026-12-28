/** What the service may answer an agent. It is checked on the agent's side too: a type comes from a check, also here. */
import type { AgentSide } from '../core/jobs/agent-side.ts';
import type { JobView, OfferedOperation } from '../core/jobs/client-side.ts';
import { choice, dictionary, list, literal, object, oneOf, record, type Schema, string } from '../kit/schema/index.ts';

export type AnswerOf<C extends keyof AgentSide> = Awaited<ReturnType<AgentSide[C]>>;

const text = string({ maxLength: 1_024, pattern: '^[^]*$', description: 'a text' });
const texts = list(text, { maxItems: 10_000 });
const only = <const S extends string>(status: S) => object({ status: literal(status) });

const offered: Schema<OfferedOperation> = object({ operation: text, targets: texts, allowed_arguments: dictionary(texts), arguments_schema: record() });
const problems = list(object({ path: text, expected: text }), { maxItems: 1_000 });

const refused = {
  invalid: object({ status: literal('invalid'), problems }),
  locked: only('locked'),
  unavailable: object({ status: literal('unavailable'), reason: literal('too_many') }),
};
const about = { job_id: text, operation: text, target: text };
const job: Readonly<Record<JobView['status'], Schema<JobView>>> = {
  running: object({ status: literal('running'), ...about }),
  cancelling: object({ status: literal('cancelling'), ...about }),
  succeeded: object({ status: literal('succeeded'), result: record(), ...about }),
  failed: object({ status: literal('failed'), code: oneOf('target_failed', 'timed_out'), ...about }),
  cancelled: object({ status: literal('cancelled'), ...about }),
};
const denied = only('denied');
const not_found = only('not_found');

const jobAnswer = choice<AnswerOf<'status'>>('status', { ...refused, ...job, not_found });

export const agentAnswers: { readonly [C in keyof AgentSide]: Schema<AnswerOf<C>> } = {
  operations: choice<AnswerOf<'operations'>>('status', { ...refused, ok: object({ status: literal('ok'), operations: list(offered, { maxItems: 1_000 }) }) }),
  plan: choice<AnswerOf<'plan'>>('status', { ...refused, denied, planned: object({ status: literal('planned'), plan_id: text, expires_at: text }) }),
  run: choice<AnswerOf<'run'>>('status', {
    ...refused,
    ...job,
    denied,
    not_found,
    busy: only('busy'),
    unavailable: object({ status: literal('unavailable'), reason: oneOf('too_many', 'not_recorded') }),
  }),
  status: jobAnswer,
  cancel: jobAnswer,
};
