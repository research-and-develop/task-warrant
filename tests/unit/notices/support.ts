/** News as the log gives them, written by hand. */
import type { EventLine, News } from '../../../src/audit/index.ts';

export const START = Date.UTC(2026, 11, 30, 9);
export const MINUTE = 60_000;
export const at = (ms: number): string => new Date(START + ms).toISOString();

export const event = (seq: number, line: Record<string, unknown>): News['events'][number] => ({ seq, line: { kind: 'event', at: at(seq), ...line } as unknown as EventLine });
export const refusal = (seq: number, client: string, count = 1, more: Partial<News['refusals'][number]> = {}): News['refusals'][number] => ({ seq, client, count, isFull: false, first: at(0), last: at(seq), reasons: ['target_not_covered'], ...more });

export const news = (more: Partial<News> = {}): News => ({ isSame: true, last: 100, anchor: null, events: [], afterKill: new Set(), refusals: [], unconfirmed: [], ...more });
