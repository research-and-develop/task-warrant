import type { Copy } from '../core/backup/asked.ts';
import type { ServerFacts } from '../core/servers/server.ts';
import { FORMAT, type OperatorCalls, type ServersAnswer } from '../link/index.ts';
import type { OperatorSide } from '../service/index.ts';
import type { SignIn } from '../sign-in/index.ts';
import type { Vault } from '../vault/index.ts';

/** So that one answer fits into a message, whatever the names and identities are. */
const MOST_CHARACTERS = 128 * 1024;

export function pageOf(servers: readonly ServerFacts[], after: string | null, copy: Copy | null = null): ServersAnswer {
  const page: ServerFacts[] = [];
  let length = 0;
  for (const server of servers.filter(({ name }) => after === null || name > after)) {
    length += JSON.stringify(server).length;
    const last = page.at(-1);
    if (last !== undefined && length > MOST_CHARACTERS) return { status: 'open', servers: page, next: last.name, copy };
    page.push(server);
  }
  return { status: 'open', servers: page, next: null, copy };
}

/** What the operator can do without a sign-in: take away, look at numbers, and at the servers while they are open. */
export const operatorCalls = (operator: OperatorSide, signIn: SignIn, vault: Vault, agents: () => number, hasPage: boolean): OperatorCalls => ({
  summary() {
    const { session, jobs, waiting, unrecorded, logFull } = operator.view();
    const { is, app, passkeys } = signIn.state;
    const about = {
      agents: agents(),
      running: jobs.filter(({ status }) => status === 'running' || status === 'cancelling').length,
      waiting,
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
  servers: (after) => (operator.view().session.state === 'open' && vault.isOpen ? pageOf(vault.servers, after, vault.copy) : { status: 'locked' }),
  async lock() {
    // First: whoever is about to open a session must not do it right after this.
    signIn.interrupt();
    const { unconfirmed } = await operator.lock();
    return { status: 'locked', unconfirmed };
  },
});
