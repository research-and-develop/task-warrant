/** The service's end of one connection: reads calls, passes them on and sends the answers. */
import type { AgentSide, NotReached, NotReachedReason } from '../core/jobs/agent-side.ts';
import type { DeskCall, OperatorDesk } from '../core/operator/desk.ts';
import type { Schema, TypeOf } from '../kit/schema/index.ts';
import { deskInputs } from './desk-words.ts';
import { FORMAT, greeting, request, withdrawal } from './format.ts';
import { type Bytes, type BytesEvents, Lines } from './lines.ts';
import { type LockAnswer, type ServersAnswer, serversInput, type Summary } from './operator-answers.ts';
import type { Quota } from './quota.ts';

type Call = (input: unknown, signal: AbortSignal) => Promise<object>;
type Calls = ReadonlyMap<string, Call>;

/** Never refused for lack of quota: whoever asks for the status in a loop must not keep a lock out. */
const ALWAYS = 'lock';

export interface Caller {
  /** False: the key was taken away. Asked before every call. */
  isWelcome(): boolean;
  /** Shared by all connections of the same name. */
  readonly quota: Quota;
}

/** What the operator can ask without a sign-in. Anything else that gives something away is at the desk, and waits for one. */
export interface OperatorCalls {
  summary(): Summary;
  lock(): Promise<LockAnswer>;
  /** Those after this name, or from the first. */
  servers(after: string | null): ServersAnswer;
}

/** An agent can reach these five calls and nothing else, because nothing else is in this list. */
export const serveAgent = (bytes: Bytes, caller: Caller, agent: AgentSide): BytesEvents =>
  new ServiceEnd(bytes, caller, true, new Map<string, Call>([
    ['scripts', (input) => agent.scripts(input)],
    ['plan', (input) => agent.plan(input)],
    ['run', (input) => agent.run(input)],
    ['status', (input, signal) => agent.status(input, signal)],
    ['cancel', (input) => agent.cancel(input)],
  ]));

/** `desk` belongs to this one connection. */
export const serveOperator = (bytes: Bytes, caller: Caller, operator: OperatorCalls, desk: OperatorDesk): BytesEvents =>
  new ServiceEnd(bytes, caller, false, new Map<string, Call>([
    ['summary', async () => operator.summary()],
    ['lock', () => operator.lock()],
    ['servers', async (input) => operator.servers(checked(serversInput, input).after)],
    ...atDesk(desk),
  ]));

/** Our own commands never send anything else. It ends the connection. */
function checked<T>(schema: Schema<T>, input: unknown): T {
  const asked = schema.parse(input);
  if (!asked.ok) throw new Error('not an input');
  return asked.value;
}

function atDesk(desk: OperatorDesk): readonly (readonly [string, Call])[] {
  const call = <C extends DeskCall>(name: C): readonly [string, Call] => [
    name,
    async (input) => {
      return desk[name](checked(deskInputs[name], input));
    },
  ];
  return [call('sign_in'), call('offer'), call('open'), call('set_up'), call('new_factor'), call('confirm_app'), call('confirm_recovery'), call('factor_off'), call('password'), call('page'), call('page_result'), call('passkey'), call('passkey_result'), call('factors'), call('remove_factor'), call('script'), call('trust'), call('untrust'), call('server'), call('backup')];
}

/** Says why and closes. */
export function turnAway(bytes: Bytes, reason: NotReachedReason): BytesEvents {
  const lines = new Lines(bytes, () => {});
  lines.send({ refused: reason });
  lines.close();
  return { bytes: () => {}, closed: () => {} };
}

const TOO_MANY: NotReached = { status: 'unavailable', reason: 'too_many' };

class ServiceEnd implements BytesEvents {
  readonly #caller: Caller;
  readonly #calls: Calls;
  readonly #lines: Lines;
  readonly #inProgress = new Map<number, AbortController>();
  #hasGreeted: boolean;

  constructor(bytes: Bytes, caller: Caller, mustGreet: boolean, calls: Calls) {
    this.#caller = caller;
    this.#calls = calls;
    this.#hasGreeted = !mustGreet;
    this.#lines = new Lines(bytes, (value) => {
      this.#read(value);
    });
  }

  bytes(chunk: Uint8Array): void {
    this.#lines.push(chunk);
  }

  closed(): void {
    this.#end();
  }

  #read(value: unknown): void {
    if (!this.#hasGreeted) {
      this.#greet(value);
      return;
    }
    const asked = request.parse(value);
    const withdrawn = withdrawal.parse(value);
    if (asked.ok) this.#call(asked.value);
    else if (withdrawn.ok) this.#withdraw(withdrawn.value.withdraw);
    else this.#end();
  }

  #greet(value: unknown): void {
    const said = greeting.parse(value);
    this.#hasGreeted = said.ok && said.value.format === FORMAT;
    this.#lines.send(this.#hasGreeted ? { format: FORMAT } : { refused: 'version' });
    if (!this.#hasGreeted) this.#end();
  }

  #call({ id, call: name, input }: TypeOf<typeof request>): void {
    const call = this.#calls.get(name);
    // None of this comes from our own programs, except from one whose key was removed.
    if (call === undefined || this.#inProgress.has(id) || !this.#caller.isWelcome()) {
      this.#end();
      return;
    }
    const isCounted = name !== ALWAYS;
    if (isCounted && !this.#caller.quota.enter()) {
      this.#lines.send({ id, answer: TOO_MANY });
      return;
    }
    const waiting = new AbortController();
    this.#inProgress.set(id, waiting);
    void this.#answer(id, call(input, waiting.signal), waiting.signal).finally(() => {
      if (isCounted) this.#caller.quota.leave();
    });
  }

  async #answer(id: number, result: Promise<object>, signal: AbortSignal): Promise<void> {
    try {
      const answer = await result;
      // Withdrawn meanwhile: the id is free again and may already belong to another call.
      if (signal.aborted) return;
      this.#inProgress.delete(id);
      this.#lines.send({ id, answer });
    } catch {
      // A bug of ours. It ends this connection and no other.
      this.#end();
    }
  }

  #withdraw(id: number): void {
    this.#inProgress.get(id)?.abort();
    this.#inProgress.delete(id);
  }

  #end(): void {
    this.#lines.close();
    for (const waiting of this.#inProgress.values()) waiting.abort();
    this.#inProgress.clear();
  }
}
