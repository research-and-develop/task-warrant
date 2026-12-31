import { FORMAT, type OperatorCalls } from '../link/index.ts';
import type { OperatorSide } from '../service/index.ts';
import type { SignIn } from '../sign-in/index.ts';
import type { Vault } from '../vault/index.ts';

/** What the operator can do without a sign-in: take away, look at numbers, and at the servers while they are open. */
export const operatorCalls = (operator: OperatorSide, signIn: SignIn, vault: Vault, agents: () => number, hasPage: boolean): OperatorCalls => ({
  summary() {
    const { session, jobs, unrecorded, logFull } = operator.view();
    const { is, app, passkeys } = signIn.state;
    const about = {
      agents: agents(),
      running: jobs.filter(({ status }) => status === 'running' || status === 'cancelling').length,
      unconfirmed: jobs.filter(({ cleanup }) => cleanup === 'unconfirmed').length,
      unrecorded,
      log_full: logFull,
      sign_in: is,
      second_factor: app || passkeys.length > 0 ? 'on' : 'off',
      app: app ? 'on' : 'off',
      page: hasPage ? 'on' : 'off',
      format: FORMAT,
    } as const;
    if (session.state === 'locked') return { status: 'locked', until: null, ...about };
    return { status: 'open', until: session.end === 'never' ? 'never' : new Date(session.end).toISOString(), ...about };
  },
  servers: () => (operator.view().session.state === 'open' && vault.isOpen ? { status: 'open', servers: vault.servers } : { status: 'locked' }),
  async lock() {
    // First: whoever is about to open a session must not do it right after this.
    signIn.interrupt();
    const { unconfirmed } = await operator.lock();
    return { status: 'locked', unconfirmed };
  },
});
