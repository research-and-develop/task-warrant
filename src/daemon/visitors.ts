import type { AgentSide } from '../core/jobs/agent-side.ts';
import type { Desk } from './desk.ts';
import { type BytesEvents, type Caller, type OperatorCalls, Quota, serveAgent, serveOperator, turnAway } from '../link/index.ts';
import { clientOf, type Visitor } from '../local/index.ts';

const QUOTA = { pace: { burst: 50, perSecond: 10 }, callsInProgress: 32 };
/** Connections: of one agent, of all agents together, and of the operator. */
export const CONNECTIONS = { perAgent: 16, agents: 128, operator: 8 } as const;

export interface VisitorsParts {
  agentSide(client: string): AgentSide;
  readonly operator: OperatorCalls;
  /** One for each connection of the operator. */
  desk(): Desk;
  readonly now: () => number;
}

/** Everybody who has proven who they are, and what each may take. */
export class Visitors {
  readonly #parts: VisitorsParts;
  /** By identity, in the order they came. */
  readonly #present = new Map<string, Set<Visitor>>();
  readonly #desks = new Map<Visitor, Desk>();
  /** Outlives the connections: who comes back has not become somebody new. */
  readonly #quotas = new Map<string, Quota>();

  constructor(parts: VisitorsParts) {
    this.#parts = parts;
  }

  /** How many different agents are connected. */
  get agents(): number {
    return [...this.#present.keys()].filter((identity) => clientOf(identity) !== null).length;
  }

  admit(visitor: Visitor): BytesEvents {
    const { identity, channel } = visitor;
    const client = clientOf(identity);
    const present = this.#present.get(identity) ?? new Set<Visitor>();
    if (client !== null && (present.size >= CONNECTIONS.perAgent || this.#connectedAgents() >= CONNECTIONS.agents)) return turnAway(channel, 'too_many');
    if (client === null && present.size >= CONNECTIONS.operator) {
      // The operator is never turned away: a lock has to get in. Nor is the one who is just about to open a session.
      const oldest = [...present].find((other) => this.#desks.get(other)?.isSignedIn !== true);
      if (oldest !== undefined) {
        present.delete(oldest);
        oldest.channel.close();
      }
    }
    present.add(visitor);
    this.#present.set(identity, present);

    const caller = { quota: this.#quota(identity), isWelcome: () => visitor.isCurrent() };
    const events = client === null ? this.#serveOperator(visitor, caller) : serveAgent(channel, caller, this.#parts.agentSide(client));
    return {
      bytes: (chunk) => {
        events.bytes(chunk);
      },
      closed: () => {
        present.delete(visitor);
        if (present.size === 0 && this.#present.get(identity) === present) this.#present.delete(identity);
        events.closed();
      },
    };
  }

  #serveOperator(visitor: Visitor, caller: Caller): BytesEvents {
    const desk = this.#parts.desk();
    this.#desks.set(visitor, desk);
    const events = serveOperator(visitor.channel, caller, this.#parts.operator, desk);
    return {
      bytes: (chunk) => {
        events.bytes(chunk);
      },
      closed: () => {
        this.#desks.delete(visitor);
        desk.closed();
        events.closed();
      },
    };
  }

  #connectedAgents(): number {
    return [...this.#present].reduce((sum, [identity, visitors]) => sum + (clientOf(identity) === null ? 0 : visitors.size), 0);
  }

  #quota(identity: string): Quota {
    const quota = this.#quotas.get(identity) ?? new Quota(QUOTA, this.#parts.now);
    this.#quotas.set(identity, quota);
    return quota;
  }
}
