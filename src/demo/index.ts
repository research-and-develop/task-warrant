/**
 * The demo environment: the one place that connects the service to synthetic
 * targets. It opens its session by itself, so no real adapter may ever be added here.
 */
import { createBroker } from '../broker/broker.ts';
import { diskUsage } from '../core/operations/disk-usage.ts';
import type { ClientSide } from '../core/jobs/client-side.ts';
import type { Warrant } from '../core/policy/warrant.ts';
import { createService, DEFAULT_LIMITS, MemoryJournal, type OperatorSide, type Runtime, systemRuntime } from '../service/index.ts';
import { demoDiskUsage } from './disk-usage.ts';

const ENVIRONMENT = 'demo';
/** The one client when nobody says otherwise. */
export const DEMO_CLIENT = 'agent-01';
const HOURS_8 = 8 * 60 * 60_000;

export interface Demo {
  /** Everybody has the same targets, and nobody sees another's jobs. */
  forClient(client: string): ClientSide;
  readonly operator: OperatorSide;
  readonly journal: MemoryJournal;
}

export function createDemo(clients: readonly string[] = [DEMO_CLIENT], runtime: Runtime = systemRuntime): Demo {
  const now = () => runtime.now();
  const adapters = [demoDiskUsage(now)];
  const journal = new MemoryJournal(1_000);
  const service = createService({
    environment: ENVIRONMENT,
    operations: adapters.map(({ operation }) => operation),
    broker: createBroker(adapters, now),
    journal,
    runtime,
    limits: DEFAULT_LIMITS,
  });
  const end = now() + HOURS_8;
  const warrants = clients.map((client): Warrant => ({
    id: `demo-${client}`,
    client,
    environment: ENVIRONMENT,
    end,
    allows: [{ operation: diskUsage.name, targets: ['web-01', 'slow-01', 'broken-01'], arguments: { mount: ['/'] } }],
  }));
  service.operator.open(end, warrants);
  return { forClient: (client) => service.forClient(client), operator: service.operator, journal };
}
