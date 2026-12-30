import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { Notice } from '../../../src/notices/index.ts';
import { listOf, noticesIn } from '../../../src/notices/what.ts';
import { at, event, news, refusal } from './support.ts';

const only = (more: Parameters<typeof news>[0]): Notice | undefined => noticesIn(news(more))[0]?.notice;

describe('what is a notice', () => {
  const cases: readonly (readonly [name: string, given: Parameters<typeof news>[0], expected: object | undefined])[] = [
    ['an unlock', { events: [event(1, { event: 'session_opened', until: 'never', warrants: ['w'], agents: ['a'], factor: 'code' })] }, { at: at(1), kind: 'session_opened', important: false, until: 'never', agents: ['a'], factor: 'code' }],
    ['a lock', { events: [event(1, { event: 'session_closed', why: 'locked' })] }, { at: at(1), kind: 'session_closed', important: false, why: 'locked' }],
    ['a changed sign-in', { events: [event(1, { event: 'sign_in_changed', what: 'passkey_added' })] }, { at: at(1), kind: 'sign_in_changed', important: true, what: 'passkey_added' }],
    ['a wrong password', { events: [event(1, { event: 'sign_in_failed', reason: 'wrong_password', count: 2, first: at(0) })] }, { at: at(1), kind: 'sign_in_failed', important: false, reason: 'wrong_password', count: 2, first: at(0) }],
    ['a wrong code', { events: [event(1, { event: 'sign_in_failed', reason: 'wrong_code', count: 1, first: at(1) })] }, { at: at(1), kind: 'sign_in_failed', important: true, reason: 'wrong_code', count: 1, first: at(1) }],
    ['a wrong passkey', { events: [event(1, { event: 'sign_in_failed', reason: 'wrong_passkey', count: 1, first: at(1) })] }, { at: at(1), kind: 'sign_in_failed', important: true, reason: 'wrong_passkey', count: 1, first: at(1) }],
    ['lost entries', { events: [event(1, { event: 'entries_lost', count: 3 })] }, { at: at(1), kind: 'entries_lost', important: true, count: 3, first: at(1) }],
    ['a start after a kill', { events: [event(1, { event: 'service_started' })], afterKill: new Set([1]) }, { at: at(1), kind: 'service_killed', important: true }],
    ['a usual start', { events: [event(1, { event: 'service_started' })], afterKill: new Set([2]) }, undefined],
    ['a stop', { events: [event(1, { event: 'service_stopped' })] }, undefined],
    ['refusals', { refusals: [refusal(1, 'a', 4)] }, { at: at(1), kind: 'refused', important: false, client: 'a', count: 4, first: at(0), reasons: ['target_not_covered'] }],
    ['a full share of the log', { refusals: [refusal(1, 'a', 4, { isFull: true, reasons: ['log_full'] })] }, { at: at(1), kind: 'log_full', important: true, client: 'a', count: 4, first: at(0) }],
    ['a target that is silent', { unconfirmed: [{ seq: 1, client: 'a', ended: Date.parse(at(1)) }] }, { at: at(1), kind: 'unconfirmed', important: true, client: 'a', count: 1, first: at(1) }],
  ];
  for (const [name, given, expected] of cases) it(name, () => assert.deepEqual(only(given), expected));
});

describe('a list', () => {
  it('has one line for each topic, by time, and cuts the oldest', () => {
    const events = [event(5, { event: 'sign_in_failed', reason: 'wrong_code', count: 2, first: at(4) }), event(2, { event: 'sign_in_failed', reason: 'wrong_code', count: 1, first: at(2) }), event(3, { event: 'session_closed', why: 'locked' }), event(1, { event: 'session_closed', why: 'ended' })];
    const refusals = [refusal(4, 'a', 3), refusal(6, 'a', 4, { first: at(6), reasons: ['busy'] })];
    const found = noticesIn(news({ events, refusals }));
    const seen = (last: number) => listOf(found, last).map((notice) => [notice.at, notice.kind, 'count' in notice ? notice.count : 0, 'first' in notice ? notice.first : '']);
    const all = [[at(1), 'session_closed', 0, ''], [at(3), 'session_closed', 0, ''], [at(5), 'sign_in_failed', 3, at(2)], [at(6), 'refused', 7, at(0)]];
    assert.deepEqual(seen(20), all);
    assert.deepEqual(seen(2), all.slice(-2));
    const merged = listOf(found, 20).at(-1);
    assert.deepEqual(merged?.kind === 'refused' && merged.reasons, ['target_not_covered', 'busy']);
  });

  it('is cut where nothing important is', () => {
    const locks = Array.from({ length: 30 }, (_, n) => event(n + 10, { event: 'session_closed', why: 'locked' }));
    const changes = [1, 2, 3].map((seq) => event(seq, { event: 'sign_in_changed', what: 'password' }));
    const seen = (last: number) => listOf(noticesIn(news({ events: [...locks, ...changes] })), last).map((notice) => notice.at);
    assert.deepEqual(seen(5), [at(1), at(2), at(3), at(38), at(39)]);
    assert.deepEqual(seen(3), [at(1), at(2), at(3)]);
    assert.deepEqual(seen(2), [at(2), at(3)]);
    for (const last of [33, 40, 100]) assert.equal(seen(last).length, 33);
  });

  it('is not filled by 1,000 agents that were refused', () => {
    const refusals = Array.from({ length: 1_000 }, (_, n) => refusal(n + 10, `agent-${n}`, 2));
    const list = listOf(noticesIn(news({ refusals, events: [event(1, { event: 'sign_in_failed', reason: 'wrong_code', count: 1, first: at(1) })] })), 20);
    assert.deepEqual(list.map(({ kind }) => kind), ['sign_in_failed', 'refused_by_many', ...Array<string>(5).fill('refused')]);
    const many = list[1];
    assert.deepEqual(many?.kind === 'refused_by_many' && [many.clients, many.count, many.first], [995, 1_990, at(0)]);
  });
});
