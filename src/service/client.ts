/** One client's side of the service. Who the client is was settled before; nothing in a call can change it. */
import {
  type ClientSide,
  jobInput,
  type JobAnswer,
  listInput,
  type NotFound,
  type PlanAnswer,
  planInput,
  type RunAnswer,
  type ScriptsAnswer,
} from '../core/jobs/client-side.ts';
import type { RefusalReason } from '../core/journal/events.ts';
import { type Context, decide, type Decision, type Permit, type Refusal } from '../core/policy/decide.ts';
import type { Request } from '../core/policy/request.ts';
import { currentGrants } from '../core/policy/warrant.ts';
import type { TrustedScript } from '../core/scripts/trusted.ts';
import type { Place } from '../core/servers/server.ts';
import type { ClientWork } from './client-work.ts';
import { Job, type JobTools } from './job.ts';
import { offeredScripts } from './offered.ts';
import type { Sessions } from './sessions.ts';

export interface ClientTools extends JobTools {
  readonly sessions: Sessions;
  readonly environment: string;
  scripts(): readonly TrustedScript[];
  places(): readonly Place[];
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

  scripts(input: unknown): ScriptsAnswer {
    const parsed = listInput.parse(input);
    if (!parsed.ok) return this.#refuse('scripts', 'malformed-request', { status: 'invalid', problems: parsed.problems });
    const session = this.#tools.sessions.current();
    if (session === null) return this.#refuse('scripts', 'session-not-open', { status: 'locked' });
    const grants = currentGrants(session.warrants, this.#client, this.#tools.environment, this.#tools.runtime.now());
    return structuredClone({ status: 'ok', ...offeredScripts(this.#tools.scripts(), this.#tools.places(), grants, parsed.value.after) });
  }

  plan(input: unknown): PlanAnswer {
    const decision = this.#decide(input);
    const work = this.#work();
    if (!decision.allowed) return this.#refuseDecision('plan', decision);
    if (work === null) return this.#refuse('plan', 'session-not-open', { status: 'locked' });
    const { script, target, arguments: args, end } = decision.permit;
    const latest = this.#tools.runtime.now() + this.#tools.limits.planMs;
    const plan = {
      id: this.#tools.runtime.newId(),
      request: { script: script.header.name, target, arguments: args },
      checksum: script.checksum,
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

    // The client looked at another version, so it has to look again.
    const scripts = this.#tools.scripts();
    if (scripts.some(({ header, checksum }) => header.name === plan.request.script && checksum !== plan.checksum)) return this.#refuseAbout('outdated', plan.request, { status: 'outdated' });
    // Decided again: the plan only remembers what was asked.
    const decision = this.#decide(plan.request, scripts);
    if (!decision.allowed) return this.#refuseDecision('run', decision);
    if (this.#isBusy(decision.permit)) return this.#refuseAbout('busy', plan.request, { status: 'busy' });
    const job = new Job(this.#tools.runtime.newId(), decision.permit, decision.permit.decidedAt, this.#tools);
    const { warrantId, environment } = decision.permit;
    const recorded = this.#tools.recorder.tryRecord({ type: 'job-started', plan: plan.id, environment, warrantId, ...job.facts });
    if (recorded === 'full') return this.#refuse('run', 'log-full', NOT_RECORDED);
    if (recorded === 'lost') return NOT_RECORDED;
    if (this.#work() !== work) {
      // Recording took time or led to a lock: the permission is gone, so nothing starts.
      this.#tools.recorder.note({ type: 'job-ended', status: 'cancelled', problem: null, exitCode: null, returned: true, ...job.facts });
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

  /** Over all sessions: a script that ignores being stopped keeps its place. One that changes something never runs twice at once on a target. */
  #isBusy({ script: { header }, target }: Permit): boolean {
    const { sessions: { jobs: { unreturned } }, limits } = this.#tools;
    if (unreturned.length >= limits.runningInAll || unreturned.filter(({ facts }) => facts.client === this.#client).length >= limits.runningJobs) return true;
    return unreturned.some(({ facts, mayChange }) => facts.script === header.name && facts.target === target && (mayChange || header.changes !== null));
  }

  #work(): ClientWork | null {
    return this.#tools.sessions.current()?.of(this.#client) ?? null;
  }

  #decide(input: unknown, scripts = this.#tools.scripts()): Decision {
    const current = this.#tools.sessions.current();
    const context: Context = {
      now: this.#tools.runtime.now(),
      session: current?.session ?? { state: 'locked' },
      client: this.#client,
      environment: this.#tools.environment,
      warrants: current?.warrants ?? [],
      scripts,
      places: this.#tools.places(),
    };
    return decide(input, context);
  }

  #refuseDecision(call: Call, { answer, reason, request }: Exclude<Decision, { readonly allowed: true }>): Refusal {
    const about = request === null ? {} : { script: request.script, target: request.target };
    this.#tools.recorder.note({ type: 'refused', client: this.#client, call, reason, ...about });
    return answer;
  }

  #refuseAbout<const A>(reason: RefusalReason, { script, target }: Request, answer: A): A {
    this.#tools.recorder.note({ type: 'refused', client: this.#client, call: 'run', reason, script, target });
    return answer;
  }

  #refuse<const A>(call: Call, reason: RefusalReason, answer: A): A {
    this.#tools.recorder.note({ type: 'refused', client: this.#client, call, reason });
    return answer;
  }
}
