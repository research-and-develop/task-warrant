import { type EventLine, lastUnlock, readNews } from '../audit/index.ts';
import type { Notice } from './notice.ts';
import { isLate, listOf, noticesIn } from './what.ts';

export type Unlock = Extract<EventLine, { readonly event: 'session_opened' }>;

/** The last unlock, and what came since. That a session ends is no news to whoever opens the next one. Null: this log knows none. */
export function sinceLastUnlock(file: string, now: number): { readonly unlock: Unlock; readonly notices: readonly Notice[] } | null {
  const last = lastUnlock(file);
  if (last === null || last.line.event !== 'session_opened') return null;
  const at = Date.parse(last.line.at);
  const news = readNews(file, { after: last.seq, since: 0, anchor: null });
  const found = news === null ? [] : noticesIn({ ...news, unconfirmed: news.unconfirmed.filter((job) => job.ended >= at && isLate(job, now)) });
  return { unlock: last.line, notices: listOf(found, Number.POSITIVE_INFINITY).filter(({ kind }) => kind !== 'session_closed') };
}
