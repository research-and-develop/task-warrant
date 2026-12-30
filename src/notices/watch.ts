/** Looks again and again, and says what is new since the last time. It tells nobody and writes nothing. */
import { AuditProblem, type News, type NewsQuestion } from '../audit/index.ts';
import type { Notice } from './notice.ts';
import { byMany, type Found, inOrder, isLate, listOf, MANY, noticesIn, oneOf } from './what.ts';

export interface WatchParts {
  /** Null: there is no log. Throws an AuditProblem when there is one that can't be read. */
  look(question: NewsQuestion): News | null;
  /** The time of day, in milliseconds since 1970. */
  now(): number;
  /** Milliseconds that never go back, however the clock is set. */
  elapsed(): number;
}

export interface Wanted {
  readonly since: number;
  readonly last: number;
}

/** The same topic comes again after so long at the earliest, with a new count. */
const AGAIN_MS = 10 * 60_000;
/** So many agents get a line of their own within ten minutes. The others share one. */
const ALONE = 20;

type LogProblem = 'log_missing' | 'log_unreadable';

export class Watch {
  readonly #parts: WatchParts;
  #mark: Omit<NewsQuestion, 'since'> = { after: 0, anchor: null };
  /** Jobs that were told, or were there before. */
  #known: ReadonlySet<number> = new Set();
  #hasLog = false;
  #problem: LogProblem | null = null;
  /** By topic, then by part: what waits until its topic may come again. */
  readonly #waiting = new Map<string, Map<string, Found>>();
  readonly #told = new Map<string, number>();

  constructor(parts: WatchParts) {
    this.#parts = parts;
  }

  /** What there is already, as a list. Everything after it comes from `next`. An AuditProblem goes to the caller. */
  begin({ since, last }: Wanted): readonly Notice[] {
    const news = this.#parts.look({ after: 0, since, anchor: null });
    return news === null ? [] : listOf(this.#new(news).filter(({ notice }) => Date.parse(notice.at) >= since), last);
  }

  next(wanted: Wanted): readonly Notice[] {
    const news = this.#look({ ...this.#mark, since: 0 });
    if (news === null || typeof news === 'string') {
      const problem = news ?? (this.#hasLog ? 'log_missing' : null);
      if (problem !== null && problem !== this.#problem) this.#put(this.#aboutLog(problem));
      this.#problem = problem;
      return this.#due([]);
    }
    this.#problem = null;
    // It is back before anybody was told.
    for (const kind of ['log_missing', 'log_unreadable']) this.#waiting.delete(kind);
    if (!this.#hasLog) return this.#list(wanted);
    if (!news.isSame) return this.#replaced(wanted);
    const found = this.#new(news);
    for (const each of found) this.#put(each);
    return this.#due(found.filter(({ topic }) => topic === null));
  }

  /** Another log lies there: what it holds is told as at the beginning, or it would stay silent until its numbers have caught up. */
  #replaced(wanted: Wanted): readonly Notice[] {
    const left = [...this.#waiting.values()].flatMap((parts) => [...parts.values()]);
    this.#waiting.clear();
    this.#mark = { after: 0, anchor: null };
    this.#known = new Set();
    const { notice } = this.#aboutLog('log_replaced');
    return [...listOf(left, wanted.last), notice, ...this.#list(wanted)];
  }

  /** If it can't be read this moment, the next look begins again. */
  #list(wanted: Wanted): readonly Notice[] {
    try {
      return this.begin(wanted);
    } catch (error) {
      if (error instanceof AuditProblem) return [];
      throw error;
    }
  }

  #look(question: NewsQuestion): News | LogProblem | null {
    try {
      return this.#parts.look(question);
    } catch (error) {
      if (error instanceof AuditProblem) return 'log_unreadable';
      throw error;
    }
  }

  /** Remembers how far this look came, and gives what wasn't there before. */
  #new(news: News): readonly Found[] {
    this.#hasLog = true;
    this.#mark = { after: news.last, anchor: news.anchor };
    const late = news.unconfirmed.filter((job) => isLate(job, this.#parts.now()));
    const fresh = late.filter(({ seq }) => !this.#known.has(seq));
    // One that is known stays so while it is unconfirmed, also when the clock says that it has only just ended.
    const known = new Set(news.unconfirmed.filter((job) => this.#known.has(job.seq) || late.includes(job)).map(({ seq }) => seq));
    this.#known = known;
    this.#forgetConfirmed(known);
    return noticesIn({ ...news, unconfirmed: fresh });
  }

  /** What was confirmed while it waited is no news any more. */
  #forgetConfirmed(known: ReadonlySet<number>): void {
    for (const [topic, parts] of this.#waiting) {
      if (!topic.startsWith('unconfirmed ')) continue;
      for (const [part, { seq }] of parts) if (!known.has(seq)) parts.delete(part);
      if (parts.size === 0) this.#waiting.delete(topic);
    }
  }

  #aboutLog(kind: LogProblem | 'log_replaced'): Found {
    return { topic: kind, part: '', seq: 0, notice: { at: new Date(this.#parts.now()).toISOString(), kind, important: true } };
  }

  #put(found: Found): void {
    if (found.topic === null) return;
    const parts = this.#waiting.get(found.topic) ?? new Map<string, Found>();
    parts.set(found.part, found);
    this.#waiting.set(found.topic, parts);
  }

  /** What may be told now, together with what never waits. */
  #due(alone: readonly Found[]): readonly Notice[] {
    const now = this.#parts.elapsed();
    for (const [topic, at] of this.#told) if (now - at >= AGAIN_MS) this.#told.delete(topic);
    const ready = [...this.#waiting.values()].map((parts) => oneOf([...parts.values()])).filter(({ topic }) => !this.#told.has(String(topic)));
    const refused = inOrder(ready.filter(({ notice }) => notice.kind === 'refused'));
    const room = Math.max(0, ALONE - [...this.#told.keys()].filter((topic) => topic.startsWith('refused ')).length);
    const [few, many] = [refused.slice(0, room), refused.slice(room)];
    const tellsMany = many.length > 0 && !this.#told.has(MANY);
    const tells = [...ready.filter(({ notice }) => notice.kind !== 'refused'), ...few, ...(tellsMany ? many : [])];
    for (const { topic } of tells) {
      if (topic === null) continue;
      this.#waiting.delete(topic);
      this.#told.set(topic, now);
    }
    if (tellsMany) this.#told.set(MANY, now);
    return inOrder([...alone, ...tells.filter((each) => !tellsMany || !many.includes(each)), ...(tellsMany ? [byMany(many)] : [])]).map(({ notice }) => notice);
  }
}
