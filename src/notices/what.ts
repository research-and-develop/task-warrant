/** Which lines of the log are worth a notice. The only place that decides it. */
import type { EventLine, News } from '../audit/index.ts';
import { type Notice, together } from './notice.ts';

export interface Found {
  /** Notices about the same topic become one. Null: each stands for itself, because only the operator can cause it. */
  readonly topic: string | null;
  /** One that has grown replaces the same part, and other parts are added. */
  readonly part: string;
  readonly seq: number;
  readonly notice: Notice;
}

/** So many agents that were refused stand alone in a list. The others share a line, or they would push out what matters. */
const ALONE = 5;
/** A target gets so long to confirm that a job has stopped, before anybody has to look after it. */
const TO_CONFIRM_MS = 60_000;
const HOUR_IN_TIME = 'yyyy-mm-ddThh'.length;

export const isLate = ({ ended }: News['unconfirmed'][number], now: number): boolean => ended <= now - TO_CONFIRM_MS;

export function noticesIn({ events, afterKill, refusals, unconfirmed }: Pick<News, 'events' | 'afterKill' | 'refusals' | 'unconfirmed'>): readonly Found[] {
  const found: Found[] = [];
  for (const { seq, line } of events) {
    const it = ofEvent(line, afterKill.has(seq));
    if (it !== null) found.push({ part: line.at.slice(0, HOUR_IN_TIME), seq, ...it });
  }
  for (const { seq, client, isFull, count, first, last, reasons } of refusals) {
    const sum = { count, first };
    const notice: Notice = isFull ? { at: last, kind: 'log_full', important: true, client, ...sum } : { at: last, kind: 'refused', important: false, client, ...sum, reasons };
    found.push({ topic: `${notice.kind} ${client}`, part: first, seq, notice });
  }
  for (const { seq, client, ended } of unconfirmed) {
    const at = new Date(ended).toISOString();
    found.push({ topic: `unconfirmed ${client}`, part: String(seq), seq, notice: { at, kind: 'unconfirmed', important: true, client, count: 1, first: at } });
  }
  return found;
}

function ofEvent(line: EventLine, isAfterKill: boolean): Pick<Found, 'topic' | 'notice'> | null {
  const { at } = line;
  switch (line.event) {
    case 'session_opened':
      return { topic: null, notice: { at, kind: 'session_opened', important: false, until: line.until, agents: line.agents, factor: line.factor } };
    case 'session_closed':
      return { topic: null, notice: { at, kind: 'session_closed', important: false, why: line.why } };
    case 'sign_in_changed':
      return { topic: null, notice: { at, kind: 'sign_in_changed', important: true, what: line.what } };
    case 'scripts_changed':
      return { topic: null, notice: { at, kind: 'scripts_changed', important: true, what: line.what, scripts: line.scripts.map(({ name }) => name) } };
    case 'servers_changed':
      return { topic: null, notice: { at, kind: 'servers_changed', important: true, what: line.what, servers: line.servers, secret: line.secret } };
    case 'backup_changed':
      return { topic: null, notice: { at, kind: 'backup_changed', important: true, what: line.what } };
    case 'secret_ending':
      return { topic: null, notice: { at, kind: 'secret_ending', important: true, secret: line.secret, servers: line.servers, ends: line.ends, days: line.days } };
    case 'sign_in_failed':
      return { topic: `sign_in_failed ${line.reason}`, notice: { at, kind: 'sign_in_failed', important: line.reason !== 'wrong_password', reason: line.reason, count: line.count, first: line.first } };
    case 'entries_lost':
      return { topic: 'entries_lost', notice: { at, kind: 'entries_lost', important: true, count: line.count, first: at } };
    case 'service_started':
      return isAfterKill ? { topic: null, notice: { at, kind: 'service_killed', important: true } } : null;
    case 'service_stopped':
      return null;
  }
}

/** For a list: one notice for each topic, the newest at the end. When it is cut, what is important stays. */
export function listOf(found: readonly Found[], last: number): readonly Notice[] {
  const alone = found.filter(({ topic }) => topic === null);
  const topics = Map.groupBy(found.filter(({ topic }) => topic !== null), ({ topic }) => topic);
  const summed = [...topics.values()].map(oneOf);
  const refused = inOrder(summed.filter(({ notice }) => notice.kind === 'refused'));
  const others = summed.filter(({ notice }) => notice.kind !== 'refused');
  const [many, few] = refused.length > ALONE ? [refused.slice(0, -ALONE), refused.slice(-ALONE)] : [[], refused];
  const all = inOrder([...alone, ...others, ...few, ...(many.length > 0 ? [byMany(many)] : [])]);
  const important = all.filter(({ notice }) => notice.important).slice(-last);
  const usual = all.filter(({ notice }) => !notice.important).slice(-last);
  return inOrder([...important, ...usual.slice(Math.max(0, important.length + usual.length - last))]).map(({ notice }) => notice);
}

/** By time, because the end of a job has no running number. That decides between equals. */
export const inOrder = (found: readonly Found[]): Found[] => [...found].sort((a, b) => (a.notice.at === b.notice.at ? a.seq - b.seq : a.notice.at < b.notice.at ? -1 : 1));

export const oneOf = (parts: readonly Found[]): Found => parts.reduce((one, other) => ({ ...(one.seq > other.seq ? one : other), notice: together(one.notice, other.notice) }));

/** Refusals of more agents than anybody wants to read about. */
export function byMany(found: readonly Found[]): Found {
  const { seq, notice } = oneOf(found);
  const { count, first } = 'count' in notice ? notice : { count: 0, first: notice.at };
  return { topic: MANY, part: String(seq), seq, notice: { at: notice.at, kind: 'refused_by_many', important: false, clients: found.length, count, first } };
}

export const MANY = 'refused_by_many';
