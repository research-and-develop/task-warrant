/** What is told, and when: in time that moves only when the test says so. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { AuditProblem } from '../../../src/audit/problem.ts';
import type { News, NewsQuestion } from '../../../src/audit/index.ts';
import { Watch } from '../../../src/notices/index.ts';
import { at, event, MINUTE, news, refusal, START } from './support.ts';

const LOCK = { event: 'session_closed', why: 'locked' };
const WRONG = (count: number) => ({ event: 'sign_in_failed', reason: 'wrong_code', count, first: at(0) });

function setUp() {
  const state = { news: news() as News | null | Error, now: START + MINUTE, elapsed: 0, asked: [] as NewsQuestion[] };
  const watch = new Watch({
    look(question) {
      state.asked.push(question);
      if (state.news instanceof Error) throw state.news;
      return state.news;
    },
    now: () => state.now,
    elapsed: () => state.elapsed,
  });
  const wanted = { since: 0, last: 20 };
  const begin = (first: Partial<News> = {}) => { state.news = news(first); return watch.begin(wanted); };
  const short = (all: ReturnType<Watch['next']>) => all.map((notice) => [notice.kind, ...('client' in notice ? [notice.client] : []), ...('count' in notice ? [notice.count] : [])].join(' '));
  /** Some time later, with this in the log. */
  const next = (given: Partial<News> | null | Error, ms = 2_000) => {
    state.elapsed += ms;
    state.now += ms;
    state.news = given === null || given instanceof Error ? given : news(given);
    return short(watch.next(wanted));
  };
  return { state, watch, begin, next, short, wanted };
}

describe('the watch', () => {
  it('begins with a list, and then asks only for what came after it', () => {
    const { state, begin, next, short } = setUp();
    const anchor = { seq: 1, at: 1, day: 1 };
    assert.deepEqual(short(begin({ last: 7, anchor, events: [event(7, LOCK)] })), ['session_closed']);
    assert.deepEqual(next({ last: 9, events: [event(9, LOCK)] }), ['session_closed']);
    assert.deepEqual(next({ last: 9 }), []);
    assert.deepEqual(state.asked, [{ after: 0, since: 0, anchor: null }, { after: 7, since: 0, anchor }, { after: 9, since: 0, anchor: null }]);
  });

  it('begins with nothing older than was asked for, and doesn\'t tell that later either', () => {
    const { state, watch, next, short } = setUp();
    const unconfirmed = [{ seq: 1, client: 'a', ended: START - MINUTE }, { seq: 2, client: 'b', ended: START }];
    state.news = news({ unconfirmed, refusals: [refusal(-5, 'old')] });
    assert.deepEqual(short(watch.begin({ since: START, last: 20 })), ['unconfirmed b 1']);
    assert.deepEqual(next({ unconfirmed }), []);
  });

  it('tells the first of a topic at once, and then at most every ten minutes, with the newest count', () => {
    const { begin, next } = setUp();
    begin({ events: [event(1, WRONG(1))] });
    assert.deepEqual(next({ events: [event(2, WRONG(2))], refusals: [refusal(3, 'a', 1)] }), ['sign_in_failed 2', 'refused a 1'], 'the list holds nothing up');
    assert.deepEqual(next({ events: [event(4, WRONG(3))], refusals: [refusal(5, 'a', 90), refusal(6, 'b', 1)] }), ['refused b 1']);
    assert.deepEqual(next({ refusals: [refusal(7, 'a', 95)] }, 9 * MINUTE), []);
    assert.deepEqual(next({}, MINUTE), ['sign_in_failed 3', 'refused a 95']);
    assert.deepEqual(next({}, 20 * MINUTE), [], 'nothing new');
  });

  it('adds what waited from one hour to the next', () => {
    const { begin, next } = setUp();
    begin();
    next({ refusals: [refusal(1, 'a', 1)] });
    next({ refusals: [refusal(2, 'a', 5)] });
    assert.deepEqual(next({ refusals: [refusal(3, 'a', 3, { first: at(60 * MINUTE) })] }, 10 * MINUTE), ['refused a 8']);
  });

  it('never waits with what only the operator can cause', () => {
    const { begin, next } = setUp();
    begin();
    for (const seq of [1, 2, 3]) assert.deepEqual(next({ events: [event(seq, LOCK)] }), ['session_closed']);
  });

  it('gives 20 agents a line of their own within ten minutes, and the others one together', () => {
    const { begin, next } = setUp();
    begin();
    const refusals = (from: number, count: number) => ({ refusals: Array.from({ length: count }, (_, n) => refusal(from + n, `agent-${from + n}`)) });
    const first = next(refusals(0, 1_000));
    assert.deepEqual([first.length, first.at(-1)], [21, 'refused_by_many 980']);
    assert.deepEqual(next(refusals(1_000, 500)), [], 'other names don\'t help');
    assert.deepEqual(next({ events: [event(1, WRONG(1))] }), ['sign_in_failed 1'], 'and bury nothing');
    const later = next({}, 10 * MINUTE);
    assert.deepEqual([later.length, later.at(-1)], [21, 'refused_by_many 480']);
  });

  it('tells a silent target after a minute, and only once, also when the clock is set back and forth', () => {
    const { state, begin, next } = setUp();
    const job = (seq: number, ended: number, client = 'a') => ({ seq, client, ended });
    begin({ unconfirmed: [job(1, START - MINUTE)] });
    const unconfirmed = [job(1, START - MINUTE), job(2, state.now), job(3, state.now, 'b')];
    assert.deepEqual(next({ unconfirmed }), []);
    assert.deepEqual(next({ unconfirmed }, MINUTE), ['unconfirmed a 1', 'unconfirmed b 1']);
    state.now -= 60 * MINUTE;
    assert.deepEqual(next({ unconfirmed }, 11 * MINUTE), [], 'the clock was set back');
    state.now += 60 * MINUTE;
    assert.deepEqual(next({ unconfirmed }, 11 * MINUTE), [], 'and is right again');
    assert.deepEqual(next({ unconfirmed: [...unconfirmed, job(4, state.now - MINUTE), job(5, state.now)] }, MINUTE), ['unconfirmed a 2']);
  });
});

it('a target that confirms while its notice waits is no news, and one that doesn\'t still is', () => {
  const { state, begin, next } = setUp();
  begin();
  const job = (seq: number, client = 'a') => ({ seq, client, ended: state.now - MINUTE });
  const [first, second, third, other] = [job(1), job(2), job(3), job(4, 'b')];
  assert.deepEqual(next({ unconfirmed: [first, other] }), ['unconfirmed a 1', 'unconfirmed b 1']);
  next({ unconfirmed: [first, second, third, other, job(5, 'b')] });
  assert.deepEqual(next({ unconfirmed: [first, third] }, 10 * MINUTE), ['unconfirmed a 1']);
});

describe('the log itself', () => {
  it('is gone or can\'t be read: told once each, and not again until it was there', () => {
    const { begin, next } = setUp();
    begin();
    assert.deepEqual([next(null), next(null), next(new AuditProblem('x')), next(new AuditProblem('y'))], [['log_missing'], [], ['log_unreadable'], []]);
    assert.deepEqual([next({}), next(null), next({}), next(null, 20 * MINUTE)], [[], [], [], ['log_missing']], 'one that comes and goes is told every ten minutes');
    assert.deepEqual([next(null, 20 * MINUTE), next({}), next(null), next({}), next(null), next({}), next({}, 20 * MINUTE)], [[], [], ['log_missing'], [], [], [], []], 'it was back before that was told again');
  });

  it('comes later, with a long history: only the newest are told', () => {
    const { state, watch, next, wanted } = setUp();
    state.news = null;
    watch.begin(wanted);
    assert.equal(next({ events: Array.from({ length: 30 }, (_, seq) => event(seq, LOCK)) }).length, 20);
  });

  it('comes later: told as a list, and its absence is no news', () => {
    const { state, watch, next, short, wanted } = setUp();
    state.news = null;
    assert.deepEqual(watch.begin(wanted), []);
    assert.deepEqual(next(null), []);
    assert.deepEqual(next({ last: 3, refusals: [refusal(1, 'a', 2), refusal(2, 'a', 3, { first: at(1) })] }), ['refused a 5']);
    state.news = new Error('a bug');
    assert.throws(() => short(watch.next(wanted)), /a bug/);
  });

  it('is another one: that is told, and then what it holds', () => {
    const { state, begin, next } = setUp();
    begin({ last: 50 });
    next({ last: 60, refusals: [refusal(1, 'a', 9)] });
    next({ last: 61, refusals: [refusal(2, 'a', 10)] });
    const other = news({ last: 2, events: [event(1, LOCK)] });
    state.news = other;
    assert.deepEqual(next({ ...other, isSame: false }), ['refused a 10', 'log_replaced', 'session_closed'], 'what still waited comes first');
    assert.deepEqual(state.asked.at(-1), { after: 0, since: 0, anchor: null });
    assert.deepEqual(next({ last: 2 }, 20 * MINUTE), [], 'nothing waits any more');
    assert.equal(state.asked.at(-1)?.after, 2);
    const unconfirmed = [{ seq: 1, client: 'a', ended: START - MINUTE }];
    assert.deepEqual(next({ unconfirmed }), ['unconfirmed a 1']);
    assert.deepEqual(next({ isSame: false, unconfirmed }), ['log_replaced', 'unconfirmed a 1'], 'a job of the other log with the same number');
  });

  it('is another one, and can\'t be read a moment later: the next look begins at its beginning', () => {
    const { state, short, wanted } = setUp();
    const answers = [null, news(), new AuditProblem('x'), news({ last: 50 }), news({ last: 50 }), news({ isSame: false }), new AuditProblem('x')];
    const asked: number[] = [];
    const other = new Watch({ look: ({ after }) => { asked.push(after); const answer = answers.length > 0 ? answers.shift() ?? null : news({ last: 3 }); if (answer instanceof Error) throw answer; return answer; }, now: () => state.now, elapsed: () => state.elapsed });
    other.begin(wanted);
    assert.deepEqual(other.next(wanted), [], 'it has just come');
    other.next(wanted);
    assert.deepEqual(short(other.next(wanted)), ['log_replaced']);
    other.next(wanted);
    assert.deepEqual(asked, [0, 0, 0, 0, 0, 50, 0, 0]);
  });
});
