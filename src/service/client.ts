/** One client's side of the service. Who the client is was settled before; nothing in a call can change it. */
import {
  type CancelAnswer,
  cancelInput,
  type ClientSide,
  listInput,
  type NotFound,
  type PlanAnswer,
  planInput,
  type RunAnswer,
  type ScriptsAnswer,
  type SkipReason,
  type StatusAnswer,
  statusInput,
} from '../core/jobs/client-side.ts';
import type { RefusalReason } from '../core/journal/events.ts';
import { type Context, decide, type Decision, type Permit, type Refusal } from '../core/policy/decide.ts';
import { type GroupRequest, planSchema, type Request } from '../core/policy/request.ts';
import { currentGrants, type Grant } from '../core/policy/warrant.ts';
import type { TrustedScript } from '../core/scripts/trusted.ts';
import type { Place } from '../core/servers/server.ts';
import type { ClientWork, Plan } from './client-work.ts';
import { Group, type GroupAsked } from './group.ts';
import { Job, type JobTools } from './job.ts';
import { offeredScripts, targetsFor } from './offered.ts';
import type { Sessions } from './sessions.ts';

export interface ClientTools extends JobTools {
  readonly sessions: Sessions;
  readonly environment: string;
  scripts(): readonly TrustedScript[];
  places(): readonly Place[];
}

type Call = keyof ClientSide;
/** What the log says of a refusal. */
type Aimed = Pick<Request, 'script' | 'target'>;

const NOT_FOUND: NotFound = { status: 'not_found' };
const NOT_RECORDED = { status: 'unavailable', reason: 'not_recorded' } as const;
const ONE_BY_ONE = { status: 'invalid', problems: [{ path: 'targets', expected: 'a plan for each target by itself, with "target": this script changes something' }] } as const;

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
    return structuredClone({ status: 'ok', ...offeredScripts(this.#tools.scripts(), this.#tools.places(), this.#grants(), parsed.value.after) });
  }

  plan(input: unknown): PlanAnswer {
    const asked = planSchema.parse(input);
    if (!asked.ok) return this.#refuse('plan', 'malformed-request', { status: 'invalid', problems: asked.problems });
    if ('targets' in asked.value) return this.#planGroup(asked.value);
    const decision = this.#decide(asked.value);
    if (!decision.allowed) return this.#refuseDecision('plan', decision);
    const { script, target, arguments: args } = decision.permit;
    return this.#keepPlan(decision.permit, { script: script.header.name, target, arguments: args });
  }

  /** All or nothing: whoever names a server that isn't open is mistaken about something. */
  #planGroup({ script, targets: wanted, arguments: args }: GroupRequest): PlanAnswer {
    const targets = wanted === 'all' ? targetsFor(script, this.#tools.scripts(), this.#tools.places(), this.#grants()) : wanted;
    const decisions = targets.map((target) => this.#decide({ script, target, arguments: args }));
    const refused = decisions.filter((decision) => !decision.allowed);
    const [first] = refused;
    // One entry in the log for one call, whatever it names.
    if (first !== undefined) {
      const answer = this.#refuseDecision('plan', first);
      return answer.status === 'denied' ? { status: 'denied', targets: refused.flatMap(({ request }) => (request === null ? [] : [request.target])) } : answer;
    }
    const [one] = decisions.filter((decision) => decision.allowed);
    if (this.#work() === null) return this.#refuse('plan', 'session-not-open', { status: 'locked' });
    if (one === undefined) return this.#refuse('plan', 'target-not-covered', { status: 'denied', targets: [] });
    if (one.permit.script.header.changes !== null) return this.#refuse('plan', 'malformed-request', ONE_BY_ONE);
    return this.#keepPlan(one.permit, { script, targets, arguments: one.permit.arguments });
  }

  #keepPlan({ script, end }: Permit, request: Plan['request']): PlanAnswer {
    const work = this.#work();
    if (work === null) return this.#refuse('plan', 'session-not-open', { status: 'locked' });
    const latest = this.#tools.runtime.now() + this.#tools.limits.planMs;
    const plan: Plan = {
      id: this.#tools.runtime.newId(),
      request,
      checksum: script.checksum,
      expiresAt: end === 'never' ? latest : Math.min(latest, end),
      begun: null,
    };
    work.addPlan(plan);
    return { status: 'planned', plan_id: plan.id, expires_at: new Date(plan.expiresAt).toISOString(), ...('targets' in request ? { servers: request.targets.length } : {}) };
  }

  run(input: unknown): RunAnswer {
    const parsed = planInput.parse(input);
    if (!parsed.ok) return this.#refuse('run', 'malformed-request', { status: 'invalid', problems: parsed.problems });
    const work = this.#work();
    if (work === null) return this.#refuse('run', 'session-not-open', { status: 'locked' });
    const plan = work.plan(parsed.value.plan_id, this.#tools.runtime.now());
    if (plan === undefined) return this.#refuse('run', 'not-found', NOT_FOUND);
    if (plan.begun !== null) return plan.begun.view();

    // The client looked at another version, so it has to look again.
    const { request } = plan;
    const about = 'targets' in request ? { ...request, target: request.targets[0] ?? '' } : request;
    const scripts = this.#tools.scripts();
    if (scripts.some(({ header, checksum }) => header.name === request.script && checksum !== plan.checksum)) return this.#refuseAbout('outdated', about, { status: 'outdated' });
    if ('targets' in request) return this.#runGroup(work, plan, request, about);
    // Decided again: the plan only remembers what was asked.
    const decision = this.#decide(request, scripts);
    if (!decision.allowed) return this.#refuseDecision('run', decision);
    if (this.#isBusy(decision.permit)) return this.#refuseAbout('busy', request, { status: 'busy' });
    const job = this.#begin(work, plan, decision.permit);
    if (job === 'not_recorded') return NOT_RECORDED;
    if (job === 'cancelled') return { status: 'locked' };
    work.addJob(plan, job);
    return job.view();
  }

  /** A server that is closed by now is skipped when it is its turn, and the others go on. */
  #runGroup(work: ClientWork, plan: Plan, asked: GroupAsked, about: Aimed): RunAnswer {
    const script = this.#tools.scripts().find(({ header }) => header.name === asked.script);
    if (script === undefined) return this.#refuseAbout('script-not-trusted', about, { status: 'denied' });
    const group = new Group(plan.id, asked, script, (target) => this.#beginIn(work, plan, asked, target));
    if (!work.addGroup(plan, group)) return this.#refuseAbout('busy', about, { status: 'busy' });
    this.#tools.sessions.current()?.turns.add(this.#client, group);
    return this.#work() === work ? group.view() : { status: 'locked' };
  }

  #beginIn(work: ClientWork, plan: Plan, { script, arguments: args }: GroupAsked, target: string): Job | SkipReason {
    const scripts = this.#tools.scripts();
    if (scripts.some(({ header, checksum }) => header.name === script && checksum !== plan.checksum)) return 'outdated';
    const decision = this.#decide({ script, target, arguments: args }, scripts);
    if (!decision.allowed) {
      this.#refuseDecision('run', decision);
      return 'denied';
    }
    return this.#isChanging(decision.permit) ? this.#refuseAbout('busy', { script, target }, 'busy') : this.#begin(work, plan, decision.permit);
  }

  /** Only what is written down begins. */
  #begin(work: ClientWork, plan: Plan, permit: Permit): Job | 'not_recorded' | 'cancelled' {
    const job = new Job(this.#tools.runtime.newId(), permit, permit.decidedAt, this.#tools, 'targets' in plan.request);
    const { warrantId, environment } = permit;
    const recorded = this.#tools.recorder.tryRecord({ type: 'job-started', plan: plan.id, environment, warrantId, ...job.facts });
    if (recorded === 'full') return this.#refuse('run', 'log-full', 'not_recorded');
    if (recorded === 'lost') return 'not_recorded';
    if (this.#work() !== work) {
      // Recording took time or led to a lock: the permission is gone, so nothing starts.
      this.#tools.recorder.note({ type: 'job-ended', status: 'cancelled', problem: null, exitCode: null, returned: true, ...job.facts });
      return 'cancelled';
    }
    this.#tools.sessions.jobs.add(job);
    job.start();
    return job;
  }

  status(input: unknown): StatusAnswer {
    const asked = statusInput.parse(input);
    if (!asked.ok) return this.#refuse('status', 'malformed-request', { status: 'invalid', problems: asked.problems });
    const work = this.#work();
    if (work === null) return this.#refuse('status', 'session-not-open', { status: 'locked' });
    const { value } = asked;
    const found = 'job_id' in value ? work.job(value.job_id)?.view() : 'target' in value ? work.group(value.group_id)?.viewOf(value.target) : work.group(value.group_id)?.view();
    return found ?? this.#refuse('status', 'not-found', NOT_FOUND);
  }

  cancel(input: unknown): CancelAnswer {
    const asked = cancelInput.parse(input);
    if (!asked.ok) return this.#refuse('cancel', 'malformed-request', { status: 'invalid', problems: asked.problems });
    const work = this.#work();
    if (work === null) return this.#refuse('cancel', 'session-not-open', { status: 'locked' });
    const found = 'job_id' in asked.value ? work.job(asked.value.job_id) : work.group(asked.value.group_id);
    if (found === undefined) return this.#refuse('cancel', 'not-found', NOT_FOUND);
    found.stop();
    return found.view();
  }

  /** Over all sessions: a script that ignores being stopped keeps its place. One that changes something never runs twice at once on a target. */
  #isBusy(permit: Permit): boolean {
    const { script: { header }, target } = permit;
    const { sessions: { jobs: { unreturned } }, limits } = this.#tools;
    if (unreturned.length >= limits.runningInAll || unreturned.filter(({ facts }) => facts.client === this.#client).length >= limits.runningJobs) return true;
    return header.changes === null ? this.#isChanging(permit) : unreturned.some(({ facts }) => facts.script === header.name && facts.target === target);
  }

  /** A version of it that changes something is still at work there. */
  #isChanging({ script, target }: Permit): boolean {
    return this.#tools.sessions.jobs.unreturned.some(({ facts, mayChange }) => mayChange && facts.script === script.header.name && facts.target === target);
  }

  #grants(): readonly Grant[] {
    return currentGrants(this.#tools.sessions.current()?.warrants ?? [], this.#client, this.#tools.environment, this.#tools.runtime.now());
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

  #refuseAbout<const A>(reason: RefusalReason, { script, target }: Aimed, answer: A): A {
    this.#tools.recorder.note({ type: 'refused', client: this.#client, call: 'run', reason, script, target });
    return answer;
  }

  #refuse<const A>(call: Call, reason: RefusalReason, answer: A): A {
    this.#tools.recorder.note({ type: 'refused', client: this.#client, call, reason });
    return answer;
  }
}
