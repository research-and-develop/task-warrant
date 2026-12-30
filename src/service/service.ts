import type { ClientSide } from '../core/jobs/client-side.ts';
import type { JournalEvent } from '../core/journal/events.ts';
import type { Factor } from '../core/operator/desk.ts';
import type { Operation } from '../core/operations/operation.ts';
import type { End } from '../core/policy/end.ts';
import type { Warrant } from '../core/policy/warrant.ts';
import { ServiceClient } from './client.ts';
import { checkLimits, type Limits } from './limits.ts';
import type { BrokerPort, Journal, Runtime } from './ports.ts';
import { Recorder } from './recorder.ts';
import { type LockReport, type OperatorView, Sessions } from './sessions.ts';
import { steadyClock } from './steady-clock.ts';

export interface ServiceParts {
  readonly environment: string;
  readonly operations: readonly Operation[];
  readonly broker: BrokerPort;
  readonly journal: Journal;
  readonly runtime: Runtime;
  readonly limits: Limits;
}

/** Never hand this to anything an agent can reach. */
export interface OperatorSide {
  /** False: it could not be recorded, and everything is locked. */
  open(end: End, warrants: readonly Warrant[], factor: Factor): boolean;
  lock(): Promise<LockReport>;
  view(): OperatorView;
  /** For what happens at the sign-in. False: it was not kept, so it must not happen. */
  record(event: JournalEvent): boolean;
  /** The clock that sessions end by. */
  now(): number;
  /** The last entry of this service, after the lock. */
  noteStop(): void;
}

export interface Service {
  readonly operator: OperatorSide;
  /** The side of one client that has been authenticated. The object knows no other. */
  forClient(client: string): ClientSide;
}

export function createService(parts: ServiceParts): Service {
  const limits = checkLimits(parts.limits);
  if (new Set(parts.operations.map(({ name }) => name)).size !== parts.operations.length) throw new Error('two operations have the same name; rename one');
  const runtime: Runtime = {
    now: steadyClock(() => parts.runtime.now(), () => parts.runtime.elapsed()),
    elapsed: () => parts.runtime.elapsed(),
    newId: () => parts.runtime.newId(),
    after: (ms, run, isIdle) => parts.runtime.after(ms, run, isIdle),
  };
  const recorder = new Recorder(parts.journal, runtime.now);
  const sessions = new Sessions(limits, recorder, runtime.now, runtime.after);
  const { environment, operations, broker } = parts;
  return {
    operator: sessions,
    forClient: (client) => new ServiceClient(client, { environment, operations, broker, runtime, recorder, limits, sessions }),
  };
}
