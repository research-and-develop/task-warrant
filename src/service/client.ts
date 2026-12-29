/** One client's side of the service. Who the client is was settled before; nothing in a call can change it. */
import {
  type ClientSide,
  jobInput,
  type JobAnswer,
  noInput,
  type NotFound,
  type OperationsAnswer,
  type PlanAnswer,
  planInput,
  type RunAnswer,
} from '../core/jobs/client-side.ts';
import type { RefusalReason } from '../core/journal/events.ts';
import type { Operation } from '../core/operations/operation.ts';
import { type Context, decide, type Decision, type Refusal } from '../core/policy/decide.ts';
import { currentGrants } from '../core/policy/warrant.ts';
import type { ClientWork } from './client-work.ts';
import { Job, type JobTools } from './job.ts';
import type { Sessions } from './sessions.ts';

export interface ClientTools extends JobTools {
  readonly sessions: Sessions;
  readonly environment: string;
  readonly operations: readonly Operation[];
}

type Call = keyof ClientSide;

const NOT_FOUND: NotFound = { status: 'not_found' };
const NOT_RECORDED = { status: 'unavailable', reason: 'not_recorded' } as const;

export class ServiceClient implements ClientSide {
  readonly #client: string;
  readonly #tools: ClientTools;

  constructor(client: string, tools: ClientTools) {
    this.#client = client;
    this.#tools = tools;
  }

  operations(input: unknown): OperationsAnswer {
    const parsed = noInput.parse(input);
    if (!parsed.ok) return this.#refuse('operations', 'malformed-request', { status: 'invalid', problems: parsed.problems });
    const session = this.#tools.sessions.current();
    if (session === null) return this.#refuse('operations', 'session-not-open', { status: 'locked' });
    const grants = currentGrants(session.warrants, this.#client, this.#tools.environment, this.#tools.runtime.now());
    const operations = grants.flatMap(({ allowance }) => {
      const operation = this.#tools.operations.find(({ name }) => name === allowance.operation);
      if (operation === undefined) return [];
      return [{ operation: operation.name, targets: allowance.targets, allowed_arguments: allowance.arguments, arguments_schema: operation.arguments.jsonSchema }];
    });
    return { status: 'ok', operations: structuredClone(operations) };
  }

  plan(input: unknown): PlanAnswer {
    const decision = this.#decide(input);
    const work = this.#work();
    if (!decision.allowed) return this.#refuseDecision('plan', decision);
    if (work === null) return this.#refuse('plan', 'session-not-open', { status: 'locked' });
    const { operation, target, arguments: args, end } = decision.permit;
    const latest = this.#tools.runtime.now() + this.#tools.limits.planMs;
    const plan = {
      id: this.#tools.runtime.newId(),
      request: { operation, target, arguments: args },
      expiresAt: end === 'never' ? latest : Math.min(latest, end),
      job: null,
    };
    work.addPlan(plan);
    return { status: 'planned', plan_id: plan.id, expires_at: new Date(plan.expiresAt).toISOString() };
  }

  run(input: unknown): RunAnswer {
    const parsed = planInput.parse(input);
    if (!parsed.ok) return this.#refuse('run', 'malformed-request', { status: 'invalid', problems: parsed.problems });
    const work = this.#work();
    if (work === null) return this.#refuse('run', 'session-not-open', { status: 'locked' });
    const plan = work.plan(parsed.value.plan_id, this.#tools.runtime.now());
    if (plan === undefined) return this.#refuse('run', 'not-found', NOT_FOUND);
    if (plan.job !== null) return plan.job.view();

    // Decided again: the plan only remembers what was asked.
    const decision = this.#decide(plan.request);
    if (!decision.allowed) return this.#refuseDecision('run', decision);
    if (this.#runningJobs() >= this.#tools.limits.runningJobs) return this.#refuse('run', 'busy', { status: 'busy' });
    const job = new Job(this.#tools.runtime.newId(), decision.permit, decision.permit.decidedAt, this.#tools);
    const { warrantId, environment } = decision.permit;
    const recorded = this.#tools.recorder.tryRecord({ type: 'job-started', plan: plan.id, environment, warrantId, ...job.facts });
    if (recorded === 'full') return this.#refuse('run', 'log-full', NOT_RECORDED);
    if (recorded === 'lost') return NOT_RECORDED;
    if (this.#work() !== work) {
      // Recording took time or led to a lock: the permission is gone, so nothing starts.
      this.#tools.recorder.note({ type: 'job-ended', status: 'cancelled', problem: null, returned: true, ...job.facts });
      return { status: 'locked' };
    }
    work.addJob(plan, job);
    this.#tools.sessions.jobs.add(job);
    job.start();
    return job.view();
  }

  status(input: unknown): JobAnswer {
    return this.#withJob('status', input, (job) => job.view());
  }

  cancel(input: unknown): JobAnswer {
    return this.#withJob('cancel', input, (job) => {
      job.stop();
      return job.view();
    });
  }

  #withJob(call: Call, input: unknown, use: (job: Job) => JobAnswer): JobAnswer {
    const parsed = jobInput.parse(input);
    if (!parsed.ok) return this.#refuse(call, 'malformed-request', { status: 'invalid', problems: parsed.problems });
    const work = this.#work();
    if (work === null) return this.#refuse(call, 'session-not-open', { status: 'locked' });
    const job = work.job(parsed.value.job_id);
    return job === undefined ? this.#refuse(call, 'not-found', NOT_FOUND) : use(job);
  }

  /** Over all sessions: a target that ignores being stopped keeps its place. */
  #runningJobs(): number {
    return this.#tools.sessions.jobs.unreturned.filter(({ facts }) => facts.client === this.#client).length;
  }

  #work(): ClientWork | null {
    return this.#tools.sessions.current()?.of(this.#client) ?? null;
  }

  #decide(input: unknown): Decision {
    const current = this.#tools.sessions.current();
    const context: Context = {
      now: this.#tools.runtime.now(),
      session: current?.session ?? { state: 'locked' },
      client: this.#client,
      environment: this.#tools.environment,
      warrants: current?.warrants ?? [],
      operations: this.#tools.operations,
    };
    return decide(input, context);
  }

  #refuseDecision(call: Call, { answer, reason, request }: Exclude<Decision, { readonly allowed: true }>): Refusal {
    const about = request === null ? {} : { operation: request.operation, target: request.target };
    this.#tools.recorder.note({ type: 'refused', client: this.#client, call, reason, ...about });
    return answer;
  }

  #refuse<const A>(call: Call, reason: RefusalReason, answer: A): A {
    this.#tools.recorder.note({ type: 'refused', client: this.#client, call, reason });
    return answer;
  }
}
