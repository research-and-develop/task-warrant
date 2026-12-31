import { LIMITS } from '../core/scripts/header.ts';

export interface Limits {
  /** How long a plan can be started. */
  readonly planMs: number;
  /** One of the minutes that a script says it may take. */
  readonly minuteMs: number;
  /** How long a stopped job may take to confirm. */
  readonly cleanupMs: number;
  /** Jobs whose script has not come back: of one client, and of all together. */
  readonly runningJobs: number;
  readonly runningInAll: number;
  /** Per client: plans that were not run, and jobs. The oldest make room. */
  readonly storedPlans: number;
  readonly storedJobs: number;
  /** Jobs the operator can still see, over all sessions. */
  readonly history: number;
}

export const DEFAULT_LIMITS: Limits = {
  planMs: 10 * 60_000,
  minuteMs: 60_000,
  cleanupMs: 5_000,
  runningJobs: 16,
  runningInAll: 32,
  storedPlans: 100,
  storedJobs: 100,
  history: 1_000,
};

/** A longer Node timer fires at once instead of late (tried on 26.15.1). */
const LONGEST_TIMER = 2 ** 31 - 1;
const MAX_MINUTES = LIMITS.minutes;

export function checkLimits(limits: Limits): Limits {
  for (const [name, value] of Object.entries(limits)) {
    if (!Number.isInteger(value) || value < 1 || value > LONGEST_TIMER) throw new RangeError(`limit ${name} must be a whole number from 1 to ${LONGEST_TIMER}`);
  }
  if (limits.minuteMs * MAX_MINUTES > LONGEST_TIMER) throw new RangeError('limit minuteMs is too long for a script that takes many of them');
  if (limits.storedJobs < limits.runningJobs) throw new RangeError('limit storedJobs must be at least runningJobs');
  return limits;
}
