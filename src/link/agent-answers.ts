/** What the service may answer an agent. It is checked on the agent's side too: a type comes from a check, also here. */
import type { AgentSide } from '../core/jobs/agent-side.ts';
import type { GroupView, JobView, OfferedScript } from '../core/jobs/client-side.ts';
import { choice, dictionary, either, integer, list, literal, object, oneOf, orNull, type Schema, string } from '../kit/schema/index.ts';
import { deniedServers, failureCode, groupAnswers, notBegun, planned, serverNames, targets, yesOrNo } from './group-answers.ts';

export type AnswerOf<C extends keyof AgentSide> = Awaited<ReturnType<AgentSide[C]>>;

const text = string({ maxLength: 1_024, pattern: '^[^]*$', description: 'a text' });
const texts = list(text, { maxItems: 10_000 });
const only = <const S extends string>(status: S) => object({ status: literal(status) });

/** As long as fifty words that an argument can be, or the names of all its arguments. */
const long = string({ maxLength: 10_000, pattern: '^[^]*$', description: 'a text' });
const offered: Schema<OfferedScript> = object({ script: text, version: text, about: text, changes: orNull(text), login: orNull(literal('ssh')), minutes: integer({ min: 0 }), secrets: texts, arguments: dictionary(long), targets });
const problems = list(object({ path: text, expected: long }), { maxItems: 1_000 });

const refused = {
  invalid: object({ status: literal('invalid'), problems }),
  locked: only('locked'),
  unavailable: object({ status: literal('unavailable'), reason: literal('too_many') }),
};
const about = { job_id: text, script: text, version: text, target: text };
const printed = string({ maxLength: 256 * 1024, pattern: '^[^]*$', description: 'a text' });
const left = { exit_code: orNull(integer({ min: Number.MIN_SAFE_INTEGER })), output: printed, errors: printed, may_still_run: yesOrNo };
const job: Readonly<Record<JobView['status'], Schema<JobView>>> = {
  running: object({ status: literal('running'), ...about }),
  cancelling: object({ status: literal('cancelling'), ...about }),
  succeeded: object({ status: literal('succeeded'), ...left, ...about }),
  failed: object({ status: literal('failed'), code: failureCode, ...left, ...about }),
  cancelled: object({ status: literal('cancelled'), ...left, ...about }),
};
const denied = only('denied');
const not_found = only('not_found');

/** A job or a group: both can be at work. */
const atWork = {
  ...job,
  running: either<JobView, GroupView>(job.running, groupAnswers.running),
  cancelling: either<JobView, GroupView>(job.cancelling, groupAnswers.cancelling),
  ended: groupAnswers.ended,
};

export const agentAnswers: { readonly [C in keyof AgentSide]: Schema<AnswerOf<C>> } = {
  scripts: choice<AnswerOf<'scripts'>>('status', { ...refused, ok: object({ status: literal('ok'), servers: serverNames, scripts: list(offered, { maxItems: 1_000 }), next: orNull(text) }) }),
  plan: choice<AnswerOf<'plan'>>('status', { ...refused, denied: deniedServers, planned }),
  run: choice<AnswerOf<'run'>>('status', {
    ...refused,
    ...atWork,
    denied,
    not_found,
    busy: only('busy'),
    outdated: only('outdated'),
    unavailable: object({ status: literal('unavailable'), reason: oneOf('too_many', 'not_recorded') }),
  }),
  status: choice<AnswerOf<'status'>>('status', { ...refused, ...atWork, ...notBegun, not_found }),
  cancel: choice<AnswerOf<'cancel'>>('status', { ...refused, ...atWork, not_found }),
};
