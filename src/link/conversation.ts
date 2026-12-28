/** The caller's end of one connection: asks, and finds the answer that belongs to each question. */
import type { NotReachedReason, Waiter } from '../core/jobs/agent-side.ts';
import type { Clock } from '../core/jobs/waiting.ts';
import type { UnknownRecord } from '../kit/schema/index.ts';
import { FORMAT, greeting, refusal, reply } from './format.ts';
import { type Bytes, type BytesEvents, Lines } from './lines.ts';

export type NotConnected = 'not_running' | 'no_answer' | 'not_accepted';

/** Opens a connection to a service that has proven itself. */
export type Connect = (events: BytesEvents) => Promise<{ readonly ok: true; readonly channel: Bytes } | { readonly ok: false; readonly reason: NotConnected }>;

export interface Patience {
  /** After this the answer counts as lost. */
  readonly ms: number;
  /** Aborts when nobody needs the answer any more. */
  readonly signal?: Waiter;
}

/** How long the first answer may take. A connection alone proves little: a suspended service accepts one too. */
const GREETING_MS = 5_000;

export class Conversation {
  readonly #clock: Clock;
  readonly #waiting = new Map<number, (answer: UnknownRecord | null) => void>();
  #lines: Lines | null = null;
  #greeted: ((outcome: 'ok' | NotReachedReason) => void) | null = null;
  #lastId = 0;
  #isOver = false;

  private constructor(clock: Clock) {
    this.#clock = clock;
  }

  static async open(connect: Connect, clock: Clock): Promise<Conversation | NotConnected> {
    const conversation = new Conversation(clock);
    const connected = await connect({
      bytes: (chunk) => conversation.#lines?.push(chunk),
      closed: () => {
        conversation.close();
      },
    });
    if (!connected.ok) return connected.reason;
    conversation.#lines = new Lines(connected.channel, (value) => {
      conversation.#read(value);
    });
    if (conversation.#isOver) conversation.#lines.close();
    return conversation;
  }

  get isOver(): boolean {
    return this.#isOver;
  }

  /** An agent's first step. The operator's commands skip it, so that they also reach a service of another version. */
  greet(): Promise<'ok' | NotReachedReason> {
    if (this.#isOver) return Promise.resolve('not_running');
    return new Promise((resolve) => {
      const cancel = this.#clock.after(GREETING_MS, () => {
        this.close();
      });
      this.#greeted = (outcome) => {
        cancel();
        this.#greeted = null;
        resolve(outcome);
      };
      this.#lines?.send({ format: FORMAT });
    });
  }

  /** The answer, or null when it was lost: then nobody knows whether the call was carried out. */
  ask(call: string, input: unknown, { ms, signal }: Patience): Promise<UnknownRecord | null> {
    if (this.#isOver || signal?.aborted === true) return Promise.resolve(null);
    this.#lastId += 1;
    const id = this.#lastId;
    return new Promise((resolve) => {
      const settle = (answer: UnknownRecord | null) => {
        cancel();
        signal?.removeEventListener('abort', withdraw);
        this.#waiting.delete(id);
        resolve(answer);
      };
      const withdraw = () => {
        this.#lines?.send({ withdraw: id });
        settle(null);
      };
      const cancel = this.#clock.after(ms, () => {
        // It stopped answering, so nothing else will come either.
        this.close();
      });
      signal?.addEventListener('abort', withdraw, { once: true });
      this.#waiting.set(id, settle);
      this.#lines?.send({ id, call, input: input ?? null });
    });
  }

  close(): void {
    if (this.#isOver) return;
    this.#isOver = true;
    this.#lines?.close();
    this.#greeted?.('not_running');
    for (const settle of [...this.#waiting.values()]) settle(null);
  }

  #read(value: unknown): void {
    if (this.#greeted !== null) {
      const [greeted, refused] = [greeting.parse(value), refusal.parse(value)];
      if (greeted.ok && greeted.value.format === FORMAT) this.#greeted('ok');
      else {
        this.#greeted(refused.ok && refused.value.refused === 'too_many' ? 'too_many' : 'version');
        this.close();
      }
      return;
    }
    const replied = reply.parse(value);
    if (replied.ok) this.#waiting.get(replied.value.id)?.(replied.value.answer);
    else this.close();
  }
}
