import type { Copy } from '../core/backup/asked.ts';
import type { Clock } from '../core/jobs/waiting.ts';
import type { Answers, Asked, DeskCall } from '../core/operator/desk.ts';
import { MAX_SERVERS, type ServerFacts } from '../core/servers/server.ts';
import type { Schema } from '../kit/schema/index.ts';
import { type Connect, Conversation, type NotConnected } from './conversation.ts';
import { deskAnswers } from './desk-words.ts';
import { lockAnswer, type LockAnswer, serversAnswer, type ServersAnswer, summaryAnswer, type Summary } from './operator-answers.ts';

/** `no_answer`: somebody is there, and what they do now is not known. */
export type Answered<T> = { readonly ok: true; readonly answer: T } | { readonly ok: false; readonly reason: NotConnected };

const SUMMARY_MS = 5_000;
/** Longer than a target may take to confirm that it stopped. */
const LOCK_MS = 15_000;
const LOCK_AGAIN_MS = 100;

export const askSummary = (connect: Connect, clock: Clock): Promise<Answered<Summary>> => askOnce(connect, clock, 'summary', SUMMARY_MS, summaryAnswer);

/** All of them. Many don't fit into one answer. */
export async function askServers(connect: Connect, clock: Clock): Promise<Answered<Pick<ServersAnswer, 'status'> & { readonly servers: readonly ServerFacts[]; readonly copy: Copy | null }>> {
  const all: ServerFacts[] = [];
  let after: string | null = null;
  for (let asked = 0; asked < MAX_SERVERS; asked++) {
    const answered: Answered<ServersAnswer> = await askOnce(connect, clock, 'servers', SUMMARY_MS, serversAnswer, { after });
    if (!answered.ok) return answered;
    if (answered.answer.status === 'locked') return { ok: true, answer: { status: 'locked', servers: [], copy: null } };
    all.push(...answered.answer.servers);
    after = answered.answer.next;
    if (after === null) return { ok: true, answer: { status: 'open', servers: all, copy: answered.answer.copy } };
  }
  return { ok: false, reason: 'no_answer' };
}

/** Asks again when the answer was lost: locking twice does no harm, and wrongly believing in a lock does. */
export async function askLock(connect: Connect, clock: Clock, keepTryingMs: number): Promise<Answered<LockAnswer>> {
  const giveUp = clock.now() + keepTryingMs;
  let answered = await askOnce(connect, clock, 'lock', LOCK_MS, lockAnswer);
  while (!answered.ok && answered.reason === 'no_answer' && clock.now() < giveUp) {
    await new Promise<void>((resolve) => void clock.after(LOCK_AGAIN_MS, resolve));
    answered = await askOnce(connect, clock, 'lock', LOCK_MS, lockAnswer);
  }
  return answered;
}

async function askOnce<T>(connect: Connect, clock: Clock, call: string, ms: number, schema: Schema<T>, input: object = {}): Promise<Answered<T>> {
  const talk = await Conversation.open(connect, clock);
  if (typeof talk === 'string') return { ok: false, reason: talk };
  const answer = await talk.ask(call, input, { ms });
  talk.close();
  const checked = schema.parse(answer);
  return checked.ok ? { ok: true, answer: checked.value } : { ok: false, reason: 'no_answer' };
}

/** Others may be waiting in front of us, and each takes its second. */
const DESK_MS = 60_000;
/** To try a login, and maybe the other exchange after it. */
const TRYING_MS = 150_000;

/** `no_answer`: the connection is gone, so whatever was signed in there is too. `too_many`: the service has too much to do. */
export type Unanswered = { readonly status: 'no_answer' | 'too_many' };

export interface FarDesk {
  ask<C extends DeskCall>(call: C, input: Asked[C]): Promise<Answers[C] | Unanswered>;
  close(): void;
}

/** One connection for everything after the sign-in, because that is where it counts. */
export async function openDesk(connect: Connect, clock: Clock): Promise<FarDesk | NotConnected> {
  const talk = await Conversation.open(connect, clock);
  if (typeof talk === 'string') return talk;
  return {
    async ask(call, input) {
      const answer = await talk.ask(call, input, { ms: call === 'server' ? TRYING_MS : DESK_MS });
      if (answer?.['status'] === 'unavailable') return { status: 'too_many' };
      const checked = deskAnswers[call].parse(answer);
      return checked.ok ? checked.value : { status: 'no_answer' };
    },
    close: () => {
      talk.close();
    },
  };
}
