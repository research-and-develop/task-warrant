import { FORMAT, type OperatorCalls } from '../link/index.ts';
import type { OperatorSide } from '../service/index.ts';

/** What the operator can do without a sign-in: take away, and look at numbers. */
export const operatorCalls = (operator: OperatorSide, agents: () => number): OperatorCalls => ({
  summary() {
    const { session, jobs, unrecorded, logFull } = operator.view();
    const numbers = {
      agents: agents(),
      running: jobs.filter(({ status }) => status === 'running' || status === 'cancelling').length,
      unconfirmed: jobs.filter(({ cleanup }) => cleanup === 'unconfirmed').length,
      unrecorded,
      log_full: logFull,
      format: FORMAT,
    };
    if (session.state === 'locked') return { status: 'locked', until: null, ...numbers };
    return { status: 'open', until: session.end === 'never' ? 'never' : new Date(session.end).toISOString(), ...numbers };
  },
  async lock() {
    const { unconfirmed } = await operator.lock();
    return { status: 'locked', unconfirmed };
  },
});
