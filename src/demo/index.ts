/**
 * The demo environment: the one place that connects the service to synthetic
 * targets. `openDemo` opens its session by itself, so no real adapter may ever be added here.
 */
import { createBroker } from '../broker/broker.ts';
import { diskUsage } from '../core/operations/disk-usage.ts';
import type { ClientSide } from '../core/jobs/client-side.ts';
import type { End } from '../core/policy/end.ts';
import type { Allowance, Warrant } from '../core/policy/warrant.ts';
import { createService, DEFAULT_LIMITS, type Journal, MemoryJournal, type OperatorSide, type Runtime, systemRuntime } from '../service/index.ts';
import { demoDiskUsage } from './disk-usage.ts';

export { madeUpSecrets } from './made-up-secrets.ts';

const ENVIRONMENT = 'demo';
/** The one client when nobody says otherwise. */
export const DEMO_CLIENT = 'agent-01';
const HOURS_8 = 8 * 60 * 60_000;

/** What any agent can be given here. */
const ALLOWS: readonly Allowance[] = [{ operation: diskUsage.name, targets: ['web-01', 'slow-01', 'broken-01'], arguments: { mount: ['/'] } }];

export interface Demo {
  readonly environment: string;
  readonly allows: readonly Allowance[];
  warrantsFor(clients: readonly string[], end: End): readonly Warrant[];
  /** Nobody sees another's jobs. */
  forClient(client: string): ClientSide;
  readonly operator: OperatorSide;
}

/** Locked. Somebody has to open it. */
export function createDemo(runtime: Runtime = systemRuntime, journal: Journal = new MemoryJournal(1_000)): Demo {
  const now = () => runtime.now();
  const adapters = [demoDiskUsage(now)];
  const service = createService({
    environment: ENVIRONMENT,
    operations: adapters.map(({ operation }) => operation),
    broker: createBroker(adapters, now),
    journal,
    runtime,
    limits: DEFAULT_LIMITS,
  });
  return {
    environment: ENVIRONMENT,
    allows: ALLOWS,
    warrantsFor: (clients, end) => clients.map((client) => ({ id: `demo-${client}`, client, environment: ENVIRONMENT, end, allows: ALLOWS })),
    forClient: (client) => service.forClient(client),
    operator: service.operator,
  };
}

/** Open for eight hours without a sign-in: only for the quick try in one process, with nothing behind it. */
export function openDemo(clients: readonly string[] = [DEMO_CLIENT], runtime: Runtime = systemRuntime, journal?: Journal): Demo {
  const demo = createDemo(runtime, journal);
  const end = demo.operator.now() + HOURS_8;
  if (!demo.operator.open(end, demo.warrantsFor(clients, end), 'none')) throw new Error('the journal could not record the session, so it stays locked');
  return demo;
}
