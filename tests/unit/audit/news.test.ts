/** What is new since the last look, with real files. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { AuditProblem, lastUnlock, type NewsQuestion, readNews } from '../../../src/audit/index.ts';
import type { JournalEntry } from '../../../src/core/journal/events.ts';
import { DAY, ended, HOUR, refused, setUp as open, SMALL, START, started } from './support.ts';

const NEW: NewsQuestion = { after: 0, since: 0, anchor: null };
const full = (at = START, client = 'a'): JournalEntry => ({ at, type: 'refused', client, call: 'run', reason: 'log-full' });
const closed = (at = START): JournalEntry => ({ at, type: 'session-closed', why: 'locked' });

function setUp(t: Parameters<typeof open>[0], limits = SMALL) {
  const all = open(t, limits);
  const look = (question: Partial<NewsQuestion> = {}) => readNews(all.file, { ...NEW, ...question }) ?? assert.fail('empty');
  return { ...all, look };
}

describe('news of the log', () => {
  it('are what has a higher number, and the next look begins where this one ended', (t) => {
    const { open, look } = setUp(t);
    const log = open();
    log.record(closed());
    const first = look();
    assert.deepEqual([first.isSame, first.last, first.events.map(({ line }) => line.event)], [true, 2, ['session_closed', 'service_started']]);
    const mark = { after: first.last, anchor: first.anchor };
    assert.deepEqual([look(mark).last, look(mark).events], [2, []]);
    log.record({ at: START + 5, type: 'sign-in-failed', reason: 'wrong-code' });
    log.record(started('j-1'));
    const second = look(mark);
    assert.deepEqual([second.isSame, second.last, second.events.map(({ seq, line }) => [seq, line.event])], [true, 4, [[3, 'sign_in_failed']]]);
    assert.deepEqual(look({ since: START + 5 }).events.map(({ line }) => line.event), ['sign_in_failed'], 'by time');
    assert.deepEqual(look({ since: START + 6 }).events, []);
  });

  it('sum up the refusals of an agent in an hour, whole, whenever one of them grows', (t) => {
    const { open, look } = setUp(t);
    const log = open();
    for (const target of ['x', 'y', 'x']) log.record(refused(target));
    log.record(refused(null, START + 1));
    log.record(refused('x', START + 2, 'b'));
    log.record(full());
    const { last, refusals } = look();
    const seen = (news: typeof refusals) => news.map(({ client, isFull, count, reasons }) => [client, isFull, count, [...reasons].sort()]);
    assert.deepEqual(seen(refusals), [['a', false, 4, ['malformed_request', 'target_not_covered']], ['a', true, 1, ['log_full']], ['b', false, 1, ['target_not_covered']]]);
    assert.deepEqual([refusals[0]?.first, refusals[0]?.last], ['2026-12-29T09:00:00.000Z', '2026-12-29T09:00:00.001Z']);
    log.record(refused('y', START + 3));
    assert.deepEqual(seen(look({ after: last }).refusals), [['a', false, 5, ['malformed_request', 'target_not_covered']]]);
    log.record(refused('y', START + HOUR));
    assert.deepEqual(look({ after: last + 1 }).refusals.map(({ count }) => count), [1], 'another hour');
  });

  it('of one agent never hide those of another', (t) => {
    const { open, look, tamper } = setUp(t);
    open().record(full(START, 'b'));
    tamper(`WITH RECURSIVE n(i) AS (SELECT 10 UNION ALL SELECT i + 1 FROM n WHERE i < 9000)
      INSERT INTO refusals SELECT 'a', i / 100, 'plan', 'target-not-covered', 'x', 'y-' || i, i, 1, 1, ${START}, ${START} FROM n`);
    const { refusals } = look();
    assert.deepEqual([refusals.filter(({ client }) => client === 'b').length, refusals.reduce((sum, { count }) => sum + count, 0)], [1, 8_992]);
  });

  it('say which start came without a stop, also when the one before was seen long ago', (t) => {
    const { open, look } = setUp(t);
    const first = open();
    first.record({ at: START, type: 'service-stopped' });
    first.close();
    const second = open();
    assert.deepEqual([...look().afterKill], []);
    second.record(closed());
    second.close();
    const { last } = look();
    open();
    assert.deepEqual([...look({ after: last }).afterKill], [last + 1]);
  });

  it('hold every job that ended and was not given back, whatever its number', (t) => {
    const { open, look } = setUp(t);
    const log = open();
    for (const job of ['runs', 'given back', 'stuck']) log.record(started(job));
    log.record(ended('given back'));
    log.record(ended('stuck', START + 7, false));
    const { last, unconfirmed } = look();
    assert.deepEqual(unconfirmed, [{ seq: 4, client: 'a', ended: START + 7 }]);
    assert.equal(look({ after: last }).unconfirmed.length, 1);
    log.record({ at: START + 9, type: 'job-returned', job: 'stuck', client: 'a', script: 'disk-report', checksum: 'a'.repeat(64), target: 'web-01' });
    assert.deepEqual(look().unconfirmed, []);
  });
});

describe('another log in its place', () => {
  it('is noticed when it is younger, and when it has caught up', (t) => {
    const [mine, other] = [setUp(t), setUp(t)];
    mine.open().record(closed());
    const { last, anchor } = mine.look();
    const theirs = other.open(START + 1);
    assert.equal(other.look({ after: last, anchor }).isSame, false, 'fewer entries');
    assert.equal(other.look({ after: last }).isSame, false, 'also without an event to compare');
    for (let count = 0; count < 5; count++) theirs.record(closed(START + 2));
    assert.equal(other.look({ after: last, anchor }).isSame, false, 'more entries');
    assert.equal(mine.look({ after: last, anchor }).isSame, true);
  });

  it('is not what a log is that has lost its old entries, or whose lost ones were counted again', (t) => {
    const { open, look, tamper } = setUp(t);
    const log = open();
    log.record({ at: START, type: 'entries-lost', count: 2 });
    const { last, anchor } = look();
    assert.equal(anchor?.seq, 1, 'that row gets another number when it grows');
    log.record({ at: START + 1, type: 'entries-lost', count: 3 });
    assert.deepEqual([look({ after: last, anchor }).isSame, look({ after: last }).events.map(({ line }) => 'count' in line && line.count)], [true, [5]]);
    log.record(closed(START + 2));
    tamper('DELETE FROM events WHERE seq = 1');
    assert.equal(look({ after: last, anchor }).isSame, false, 'too early for that');
    tamper(`INSERT INTO days VALUES (${1 + 90}, 1)`);
    assert.equal(look({ after: last, anchor }).isSame, true);
  });
});

it('nothing was written yet, or something else lies there', (t) => {
  const { file, tamper, open } = setUp(t);
  tamper('SELECT 1');
  assert.deepEqual([readNews(file, NEW), lastUnlock(file)], [null, null]);
  open();
  tamper("INSERT INTO events (seq, day, at, event, detail) VALUES (9, 1, 1, 'you-won', '{}')");
  assert.throws(() => readNews(file, NEW), AuditProblem);
  tamper('DELETE FROM events WHERE seq = 9');
  tamper(`INSERT INTO refusals VALUES ('a', 1, 'plan', 'busy', '', '', 9, 1, 1, 9000000000000000, 1)`);
  assert.throws(() => readNews(file, NEW), AuditProblem, 'no date is so late');
});

it('the last unlock is the newest one', (t) => {
  const { file, open } = setUp(t, { ...SMALL, days: 90 });
  const log = open();
  assert.equal(lastUnlock(file), null);
  for (const [n, factor] of (['code', 'passkey'] as const).entries()) log.record({ at: START + n * DAY, type: 'session-opened', end: 'never', warrants: ['w'], agents: ['a'], factor });
  log.record(closed(START + 2 * DAY));
  const { seq, line } = lastUnlock(file) ?? assert.fail();
  assert.deepEqual([seq, line.event === 'session_opened' && line.factor], [3, 'passkey']);
});
