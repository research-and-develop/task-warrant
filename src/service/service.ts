import type { ClientSide } from '../core/jobs/client-side.ts';
import type { JournalEvent } from '../core/journal/events.ts';
import type { Factor } from '../core/operator/desk.ts';
import type { End } from '../core/policy/end.ts';
import type { Warrant } from '../core/policy/warrant.ts';
import type { TrustedScript } from '../core/scripts/trusted.ts';
import type { Place } from '../core/servers/server.ts';
import { ServiceClient } from './client.ts';
import { checkLimits, type Limits } from './limits.ts';
import type { BrokerPort, Journal, Runtime } from './ports.ts';
import { Recorder } from './recorder.ts';
import { type LockReport, type OperatorView, Sessions } from './sessions.ts';
import { steadyClock } from './steady-clock.ts';

export interface ServiceParts {
  readonly environment: string;
  /** Those that are trusted now, by their names. Asked at each call, so a new version counts at once. */
  scripts(): readonly TrustedScript[];
  /** Where they can run now. Asked at each call too. */
  places(): readonly Place[];
  readonly broker: BrokerPort;
  readonly journal: Journal;
  readonly runtime: Runtime;
  readonly limits: Limits;
  /** The session was closed, by whom or whatever. Called at once, and must not throw. */
  readonly onClosed?: () => void;
}

/** Never hand this to anything an agent can reach. */
export interface OperatorSide {
  /** False: it could not be recorded, and everything is locked. */
  open(end: End, warrants: readonly Warrant[], factor: Factor): boolean;
  lock(): Promise<LockReport>;
  view(): OperatorView;
  /** Stops every job that runs one of these, and what waits for its turn. The same below. */
  stopScripts(names: readonly string[]): void;
  /** Stops every job on this target, which is gone. Another one of this name is closed, unless all are open. */
  stopOn(target: string): void;
  /** For what happens at the sign-in. False: it was not kept, so it must not happen. */
  record(event: JournalEvent): boolean;
  /** What is granted now. Empty while it is locked. */
  warrants(): readonly Warrant[];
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
  const runtime: Runtime = {
    now: steadyClock(() => parts.runtime.now(), () => parts.runtime.elapsed()),
    elapsed: () => parts.runtime.elapsed(),
    newId: () => parts.runtime.newId(),
    after: (ms, run, isIdle) => parts.runtime.after(ms, run, isIdle),
  };
  const recorder = new Recorder(parts.journal, runtime.now);
  const sessions = new Sessions(limits, recorder, runtime.now, runtime.after, () => parts.onClosed?.());
  return {
    operator: sessions,
    forClient: (client) => new ServiceClient(client, { environment: parts.environment, scripts: () => parts.scripts(), places: () => parts.places(), broker: parts.broker, runtime, recorder, limits, sessions, onReturned: () => sessions.goOn() }),
  };
}
