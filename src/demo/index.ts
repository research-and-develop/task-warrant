/**
 * The demo environment: targets that are only names. `twarrantd` runs real scripts for them. `openDemo` opens its
 * session by itself, so it has made-up scripts and answers, and nothing in this folder can start a program.
 */
import { createBroker } from '../broker/broker.ts';
import type { Runner } from '../broker/runner.ts';
import type { ClientSide } from '../core/jobs/client-side.ts';
import type { End } from '../core/policy/end.ts';
import type { Allowance, Warrant } from '../core/policy/warrant.ts';
import type { TrustedScript } from '../core/scripts/trusted.ts';
import { createService, DEFAULT_LIMITS, type Journal, MemoryJournal, type OperatorSide, type Runtime, systemRuntime } from '../service/index.ts';
import { demoRunner, demoScripts } from './scripts.ts';

export { madeUpSecrets } from './made-up-secrets.ts';

const ENVIRONMENT = 'demo';
const TARGETS = ['web-01', 'db-01'] as const;
/** The one client when nobody says otherwise. */
export const DEMO_CLIENT = 'agent-01';
const HOURS_8 = 8 * 60 * 60_000;

export interface DemoParts {
  /** Those that are trusted now, in the order of their names. */
  scripts(): readonly TrustedScript[];
  readonly runner: Runner;
  readonly runtime?: Runtime;
  readonly journal?: Journal;
}

/** Which scripts an unlock opens. */
export type Choice = Pick<Allowance, 'scripts' | 'mayChange'>;

export const EVERYTHING: Choice = { scripts: 'all', mayChange: true };

export interface Demo {
  readonly environment: string;
  readonly targets: readonly string[];
  scripts(): readonly TrustedScript[];
  warrantsFor(clients: readonly string[], end: End, choice: Choice): readonly Warrant[];
  /** Nobody sees another's jobs. */
  forClient(client: string): ClientSide;
  readonly operator: OperatorSide;
}

/** Locked. Somebody has to open it. */
export function createDemo({ scripts, runner, runtime = systemRuntime, journal = new MemoryJournal(1_000) }: DemoParts): Demo {
  const service = createService({ environment: ENVIRONMENT, scripts, broker: createBroker(runner, () => runtime.now()), journal, runtime, limits: DEFAULT_LIMITS });
  return {
    environment: ENVIRONMENT,
    targets: TARGETS,
    scripts,
    warrantsFor: (clients, end, choice) => clients.map((client) => ({ id: `demo-${client}`, client, environment: ENVIRONMENT, end, allows: [{ ...choice, targets: TARGETS }] })),
    forClient: (client) => service.forClient(client),
    operator: service.operator,
  };
}

/** Open for eight hours without a sign-in: only for the quick try in one process, with nothing behind it. */
export function openDemo(clients: readonly string[] = [DEMO_CLIENT], runtime: Runtime = systemRuntime, journal?: Journal): Demo {
  const demo = createDemo({ scripts: () => demoScripts, runner: demoRunner, runtime, ...(journal === undefined ? {} : { journal }) });
  const end = demo.operator.now() + HOURS_8;
  if (!demo.operator.open(end, demo.warrantsFor(clients, end, EVERYTHING), 'none')) throw new Error('the journal could not record the session, so it stays locked');
  return demo;
}
