/** What agents work with: the service, with whatever runs scripts behind the gate. The one place that connects the two. */
import { createBroker } from '../broker/broker.ts';
import type { Runner } from '../broker/runner.ts';
import type { ClientSide } from '../core/jobs/client-side.ts';
import type { End } from '../core/policy/end.ts';
import type { Choice, Warrant } from '../core/policy/warrant.ts';
import type { TrustedScript } from '../core/scripts/trusted.ts';
import type { Place } from '../core/servers/server.ts';
import { createService, DEFAULT_LIMITS, type Journal, type OperatorSide, type Runtime } from '../service/index.ts';

export interface EnvironmentParts {
  /** Stands in the log beside each job. */
  readonly name: string;
  /** Those that are trusted now, in the order of their names. */
  scripts(): readonly TrustedScript[];
  places(): readonly Place[];
  readonly runner: Runner;
  readonly runtime: Runtime;
  readonly journal: Journal;
  /** The session was closed. Called at once, and must not throw. */
  readonly onClosed?: () => void;
}

export const EVERYTHING: Choice = { scripts: 'all', mayChange: true };

export interface Environment {
  readonly name: string;
  places(): readonly Place[];
  scripts(): readonly TrustedScript[];
  warrantsFor(clients: readonly string[], end: End, choice: Choice): readonly Warrant[];
  /** Nobody sees another's jobs. */
  forClient(client: string): ClientSide;
  readonly operator: OperatorSide;
}

/** Locked. Somebody has to open it. */
export function createEnvironment({ name, scripts, places, runner, runtime, journal, onClosed = () => {} }: EnvironmentParts): Environment {
  const service = createService({ environment: name, scripts, places, broker: createBroker(runner, () => runtime.now()), journal, runtime, limits: DEFAULT_LIMITS, onClosed });
  return {
    name,
    places,
    scripts,
    warrantsFor: (clients, end, choice) => clients.map((client) => ({ id: `${name}-${client}`, client, environment: name, end, allows: [{ ...choice, targets: 'all' }] })),
    forClient: (client) => service.forClient(client),
    operator: service.operator,
  };
}
