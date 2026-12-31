/**
 * May this request run? The one place that says yes. The order of the checks
 * is part of the contract (docs/design.md#how-a-request-is-decided): it settles
 * what a refused client can learn.
 */
import type { Problem } from '../../kit/schema/index.ts';
import { argumentsOf, type ArgumentValues } from '../scripts/arguments.ts';
import type { TrustedScript } from '../scripts/trusted.ts';
import type { Place } from '../servers/server.ts';
import { earlierEnd, type End, endsBefore } from './end.ts';
import { type Request, requestSchema } from './request.ts';
import { isOpen, type Session } from './session.ts';
import { coversChange, coversName, coversTarget, currentGrants, type Warrant } from './warrant.ts';

/** What the service knows by itself. Nothing in here may come from the request. */
export interface Context {
  /** Milliseconds since 1970 in UTC. */
  readonly now: number;
  readonly session: Session;
  /** The authenticated client, never the name it claims. */
  readonly client: string;
  readonly environment: string;
  readonly warrants: readonly Warrant[];
  /** Those that are trusted now. */
  readonly scripts: readonly TrustedScript[];
  /** Those that there are now. */
  readonly places: readonly Pick<Place, 'name'>[];
}

/** All that the client may be told about a refusal. */
export type Refusal = { readonly status: 'invalid'; readonly problems: readonly Problem[] } | { readonly status: 'locked' } | { readonly status: 'denied' };

/** For the operator only. */
export type Reason =
  | 'malformed-request'
  | 'session-not-open'
  | 'script-not-covered'
  | 'script-not-trusted'
  | 'change-not-covered'
  | 'malformed-arguments'
  | 'target-not-covered';

export type Decision =
  | { readonly allowed: true; readonly permit: Permit }
  | {
      readonly allowed: false;
      readonly answer: Refusal;
      /** For the operator, like `request`: what was asked, or null when it was malformed. */
      readonly reason: Reason;
      readonly request: Request | null;
    };

/**
 * Proof that `decide` allowed exactly this. Only this file can create one, and
 * a copy or a look-alike fails `isPermit`. It guards against our own mistakes,
 * not against hostile code in the same process.
 */
class Permit {
  readonly #decided = true;
  readonly client: string;
  readonly environment: string;
  /** In the version that was trusted at that moment. */
  readonly script: TrustedScript;
  readonly target: string;
  readonly arguments: ArgumentValues;
  readonly warrantId: string;
  readonly decidedAt: number;
  /** When the warrant or the session ends, whichever is first. */
  readonly end: End;

  constructor(context: Context, script: TrustedScript, target: string, args: ArgumentValues, warrant: Warrant, end: End) {
    this.client = context.client;
    this.environment = context.environment;
    this.script = script;
    this.target = target;
    this.arguments = args;
    this.warrantId = warrant.id;
    this.decidedAt = context.now;
    this.end = end;
    Object.freeze(this);
  }

  static is(value: unknown): value is Permit {
    return typeof value === 'object' && value !== null && #decided in value;
  }
}

export type { Permit };

export const isPermit = (value: unknown): value is Permit => Permit.is(value);

export function decide(input: unknown, context: Context): Decision {
  const request = requestSchema.parse(input);
  if (!request.ok) return refuse({ status: 'invalid', problems: request.problems }, 'malformed-request', null);
  const { session } = context;
  if (!isOpen(session, context.now)) return refuse({ status: 'locked' }, 'session-not-open', request.value);
  return decideByWarrant(request.value, context, session.end);
}

function decideByWarrant(request: Request, context: Context, sessionEnd: End): Decision {
  const named = currentGrants(context.warrants, context.client, context.environment, context.now).filter(({ allowance }) => coversName(allowance, request.script));
  if (named.length === 0) return refuse({ status: 'denied' }, 'script-not-covered', request);

  const script = context.scripts.find(({ header }) => header.name === request.script);
  if (script === undefined) return refuse({ status: 'denied' }, 'script-not-trusted', request);
  const covering = named.filter(({ allowance }) => coversChange(allowance, script.header));
  if (covering.length === 0) return refuse({ status: 'denied' }, 'change-not-covered', request);

  // Only now: a client without a warrant must not learn what a script expects.
  const args = argumentsOf(script.header).parse(request.arguments, 'arguments');
  if (!args.ok) return refuse({ status: 'invalid', problems: args.problems }, 'malformed-arguments', request);

  const isThere = context.places.some(({ name }) => name === request.target);
  const [first, ...others] = covering.filter(({ allowance }) => isThere && coversTarget(allowance, request.target)).map(({ warrant }) => warrant);
  if (first === undefined) return refuse({ status: 'denied' }, 'target-not-covered', request);
  const longest = others.reduce((best, warrant) => (endsBefore(best.end, warrant.end) ? warrant : best), first);
  return { allowed: true, permit: new Permit(context, script, request.target, args.value, longest, earlierEnd(longest.end, sessionEnd)) };
}

const refuse = (answer: Refusal, reason: Reason, request: Request | null): Decision => ({ allowed: false, answer, reason, request });
