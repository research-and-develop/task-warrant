/**
 * May this request run? The one place that says yes. The order of the checks
 * is part of the contract (docs/design.md#how-a-request-is-decided): it settles
 * what a refused client can learn.
 */
import type { Problem, UnknownRecord } from '../../kit/schema/index.ts';
import type { Operation } from '../operations/operation.ts';
import { isRunning } from './end.ts';
import { type Request, requestSchema } from './request.ts';
import { isOpen, type Session } from './session.ts';
import { coversArguments, type Warrant } from './warrant.ts';

/** What the service knows by itself. Nothing in here may come from the request. */
export interface Context {
  /** Milliseconds since 1970 in UTC. */
  readonly now: number;
  readonly session: Session;
  /** The authenticated client, never the name it claims. */
  readonly client: string;
  readonly environment: string;
  readonly warrants: readonly Warrant[];
  readonly operations: readonly Operation[];
}

/** All that the client may be told about a refusal. */
export type Refusal = { readonly status: 'invalid'; readonly problems: readonly Problem[] } | { readonly status: 'locked' } | { readonly status: 'denied' };

/** For the operator only. */
export type Reason =
  | 'malformed-request'
  | 'session-not-open'
  | 'operation-not-covered'
  | 'operation-unknown'
  | 'malformed-arguments'
  | 'target-not-covered'
  | 'arguments-not-covered';

export type Decision = { readonly allowed: true; readonly permit: Permit } | { readonly allowed: false; readonly answer: Refusal; readonly reason: Reason };

/**
 * Proof that `decide` allowed exactly this. Only this file can create one, and
 * a copy or a look-alike fails `isPermit`. It guards against our own mistakes,
 * not against hostile code in the same process.
 */
class Permit {
  readonly #decided = true;
  readonly client: string;
  readonly environment: string;
  readonly operation: string;
  readonly target: string;
  readonly arguments: UnknownRecord;
  readonly warrantId: string;
  readonly decidedAt: number;

  constructor(context: Context, request: Request, args: UnknownRecord, warrantId: string) {
    this.client = context.client;
    this.environment = context.environment;
    this.operation = request.operation;
    this.target = request.target;
    this.arguments = args;
    this.warrantId = warrantId;
    this.decidedAt = context.now;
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
  if (!request.ok) return refuse({ status: 'invalid', problems: request.problems }, 'malformed-request');
  if (!isOpen(context.session, context.now)) return refuse({ status: 'locked' }, 'session-not-open');
  return decideByWarrant(request.value, context);
}

function decideByWarrant(request: Request, context: Context): Decision {
  const covering = context.warrants
    .filter((warrant) => warrant.client === context.client && warrant.environment === context.environment && isRunning(warrant.end, context.now))
    .flatMap((warrant) => warrant.allows.map((allowance) => ({ warrantId: warrant.id, allowance })))
    .filter(({ allowance }) => allowance.operation === request.operation);
  if (covering.length === 0) return refuse({ status: 'denied' }, 'operation-not-covered');

  const operation = context.operations.find(({ name }) => name === request.operation);
  if (operation === undefined) return refuse({ status: 'denied' }, 'operation-unknown');

  // Only now: a client without a warrant must not learn what an operation expects.
  const args = operation.arguments.parse(request.arguments, 'arguments');
  if (!args.ok) return refuse({ status: 'invalid', problems: args.problems }, 'malformed-arguments');

  const onTarget = covering.filter(({ allowance }) => allowance.targets.includes(request.target));
  if (onTarget.length === 0) return refuse({ status: 'denied' }, 'target-not-covered');

  const match = onTarget.find(({ allowance }) => coversArguments(allowance, args.value));
  if (match === undefined) return refuse({ status: 'denied' }, 'arguments-not-covered');
  return { allowed: true, permit: new Permit(context, request, args.value, match.warrantId) };
}

const refuse = (answer: Refusal, reason: Reason): Decision => ({ allowed: false, answer, reason });
