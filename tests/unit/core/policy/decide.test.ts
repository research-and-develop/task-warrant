import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { type Context, decide, isPermit, type Permit } from '../../../../src/core/policy/decide.ts';
import type { End } from '../../../../src/core/policy/end.ts';
import type { Session } from '../../../../src/core/policy/session.ts';
import type { Allowance, Warrant } from '../../../../src/core/policy/warrant.ts';
import { trusted } from '../scripts/trusted.ts';

const NOW = 1_000;
const REPORT = trusted('disk-report', { args: [{ name: 'limit', kind: 'number', min: 1, max: 100 }] });
const PACK = trusted('pack-notes', { changes: 'packs notes' }, 'b');

const allowance = (target: string, scripts: Allowance['scripts'] = [REPORT.header.name], mayChange = true): Allowance => ({ scripts, mayChange, targets: [target] });
const warrant = (id: string, allows: readonly Allowance[], change: Partial<Warrant> = {}): Warrant => ({ id, client: 'agent-01', environment: 'demo', end: 2_000, allows, ...change });
const context = (change: Partial<Context> = {}): Context => ({
  now: NOW,
  session: { state: 'open', end: 9_000 },
  client: 'agent-01',
  environment: 'demo',
  warrants: [warrant('w1', [allowance('web-01')])],
  scripts: [REPORT, PACK],
  places: [{ name: 'web-01' }, { name: 'web-02' }, { name: 'db-01' }],
  ...change,
});
const request = (target = 'web-01', limit: unknown = 80) => ({ script: 'disk-report', target, arguments: { limit } });
const packing = (target = 'web-01') => ({ script: 'pack-notes', target, arguments: {} });

function allowed(input: unknown, given: Context): Permit {
  const decision = decide(input, given);
  assert.ok(decision.allowed, 'expected the request to be allowed');
  return decision.permit;
}

function refused(input: unknown, given: Context): string {
  const decision = decide(input, given);
  assert.ok(!decision.allowed, 'expected the request to be refused');
  return `${decision.answer.status}: ${decision.reason}`;
}

describe('decide', () => {
  it('allows exactly what one warrant covers, over every combination', () => {
    const sessions: readonly (readonly [Session, openAt: (now: number) => boolean])[] = [
      [{ state: 'locked' }, () => false],
      [{ state: 'open', end: 'never' }, () => true],
      [{ state: 'open', end: 2_500 }, (now) => now < 2_500],
    ];
    // The expectation is this list, written out by hand, not derived from the warrants.
    const covered = new Set([
      ...['agent-01 demo disk-report web-01 2000', 'agent-01 demo pack-notes web-02 2000', 'agent-01 demo disk-report web-02 2000'],
      ...['agent-02 demo disk-report web-01 3000', 'agent-01 live pack-notes web-01 3000'],
    ]);
    const warrants = [
      warrant('w1', [allowance('web-01'), allowance('web-02', 'all')]),
      // Only what reads, so pack-notes isn't covered.
      warrant('w2', [allowance('web-01', 'all', false)], { client: 'agent-02', end: 3_000 }),
      warrant('w3', [allowance('web-01', ['pack-notes', 'not-trusted'])], { environment: 'live', end: 3_000 }),
    ];
    let yes = 0;
    let no = 0;
    for (const [session, openAt] of sessions)
      for (const now of [0, 1_999, 2_000, 2_499, 2_500, 2_999, 3_000])
        for (const client of ['agent-01', 'agent-02', 'agent-03'])
          for (const environment of ['demo', 'live'])
            for (const script of ['disk-report', 'pack-notes', 'not-trusted'])
              for (const target of ['web-01', 'web-02', 'web-03']) {
                const key = `${client} ${environment} ${script} ${target}`;
                const expected = openAt(now) && [2_000, 3_000].some((end) => covered.has(`${key} ${end}`) && now < end);
                const input = script === 'disk-report' ? request(target) : { script, target, arguments: {} };
                const decision = decide(input, context({ session, now, client, environment, warrants }));
                assert.equal(decision.allowed, expected, `${key} at ${now}, session ${JSON.stringify(session)}`);
                if (expected) yes += 1;
                else no += 1;
              }
    // 3 grants until 2000 at 2 of the times, 2 until 3000: at 6 times without an end, at 4 before 2500.
    assert.deepEqual([yes, no], [2 * 3 * 2 + 2 * (6 + 4), 3 * 7 * 3 * 2 * 3 * 3 - 32]);
  });

  it('never puts a request together from two grants', () => {
    const halves = [allowance('web-01'), allowance('web-02', ['pack-notes'])];
    for (const warrants of [[warrant('w1', halves)], halves.map((half, index) => warrant(`w${index}`, [half]))]) {
      assert.equal(refused(packing(), context({ warrants })), 'denied: target-not-covered');
      assert.equal(refused(request('web-02'), context({ warrants })), 'denied: target-not-covered');
    }
  });

  it('tells the operator the reason, and the client only the status', () => {
    assert.equal(refused(request('web-02'), context()), 'denied: target-not-covered');
    assert.equal(refused(packing(), context()), 'denied: script-not-covered');
    assert.equal(refused(packing(), context({ warrants: [warrant('w1', [allowance('web-01', 'all', false)])] })), 'denied: change-not-covered');
    assert.equal(refused(request(), context({ scripts: [] })), 'denied: script-not-trusted');
    assert.equal(refused(request(), context({ session: { state: 'locked' } })), 'locked: session-not-open');
    for (const limit of [0, 101, '80', 1.5, null]) assert.equal(refused(request('web-01', limit), context()), 'invalid: malformed-arguments', String(limit));
    for (const args of [{}, { limit: 1, force: true }, { Limit: 1 }]) assert.equal(refused({ ...request(), arguments: args }, context()), 'invalid: malformed-arguments');
    assert.equal(refused({ ...request(), force: true }, context()), 'invalid: malformed-request');
    const decision = decide(request('web-02'), context());
    assert.ok(!decision.allowed);
    assert.deepEqual(decision.answer, { status: 'denied' });
    assert.equal(decision.request?.target, 'web-02');
    const malformed = decide({ ...request(), force: true }, context());
    assert.equal(!malformed.allowed && malformed.request, null);
  });

  it('does not explain the arguments of a script that is not open', () => {
    const wrong = { script: 'pack-notes', target: 'web-01', arguments: { any: 1 } };
    for (const allows of [[allowance('web-01')], [allowance('web-01', 'all', false)]]) assert.match(refused(wrong, context({ warrants: [warrant('w1', allows)] })), /^denied/);
  });

  it('takes the version that is trusted now: one that begins to change something leaves a session that only reads', () => {
    const warrants = [warrant('w1', [allowance('web-01', 'all', false)])];
    assert.equal(allowed(request(), context({ warrants })).script, REPORT);
    const next = trusted('disk-report', { ...REPORT.header, changes: 'deletes logs' }, 'c');
    assert.equal(refused(request(), context({ warrants, scripts: [next] })), 'denied: change-not-covered');
    assert.equal(allowed(request(), context({ scripts: [next] })).script, next, 'and counts at once where it may');
  });

  it('allows nothing when a time is broken or missing', () => {
    const broken = [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, undefined, null, '9000', 'forever'] as unknown as End[];
    for (const end of broken) {
      assert.match(refused(request(), context({ session: { state: 'open', end } })), /^locked/);
      assert.match(refused(request(), context({ warrants: [warrant('w1', [allowance('web-01')], { end })] })), /^denied/);
    }
    for (const now of [Number.NaN, Number.NEGATIVE_INFINITY]) {
      const endless = context({ now, session: { state: 'open', end: 'never' }, warrants: [warrant('w1', [allowance('web-01')], { end: 'never' })] });
      assert.match(refused(request(), endless), /^locked/);
    }
  });

  it('stays locked even if a locked session still carries an end', () => {
    const session = { state: 'locked', end: 9_000 } as unknown as Session;
    assert.equal(refused(request(), context({ session })), 'locked: session-not-open');
  });

  it('reads each field once, so the checked value is the one that is used', () => {
    const answers = ['web-01', 'db-01'];
    const input = { ...request(), get target() { return answers.shift(); } };
    assert.equal(allowed(input, context()).target, 'web-01');
    assert.deepEqual(answers, ['db-01']);
  });

  it('finds nothing by accident under names every object has', () => {
    for (const target of ['constructor', 'valueof']) assert.equal(refused(request(target), context()), 'denied: target-not-covered');
    for (const script of ['constructor', 'valueof']) assert.equal(refused({ ...request(), script }, context()), 'denied: script-not-covered');
    assert.match(refused(JSON.parse('{"script":"disk-report","target":"web-01","arguments":{"limit":1},"__proto__":{}}'), context()), /^invalid/);
  });

  it('allows nothing when a warrant is written in another way than we do', () => {
    const texts = [{ targets: 'web-01-old' }, { scripts: 'disk-report-old' }] as unknown as Partial<Allowance>[];
    for (const wrong of texts) assert.throws(() => decide(request(), context({ warrants: [warrant('w1', [{ ...allowance('web-01'), ...wrong }])] })), TypeError);
    const loose = { ...allowance('web-01', 'all'), mayChange: 'false' } as unknown as Allowance;
    assert.equal(refused(packing(), context({ warrants: [warrant('w1', [loose])] })), 'denied: change-not-covered');
  });

  it('compares names exactly', () => {
    for (const script of ['disk-repor', 'disk-report2', 'all']) assert.match(refused({ ...request(), script }, context()), /^denied/);
    for (const script of ['Disk-report', 'disk-report ', '*', '', 'disk-report\n', 'x'.repeat(65)]) assert.match(refused({ ...request(), script }, context()), /^invalid/);
    for (const target of ['web-0', 'web-011', 'web.01']) assert.match(refused(request(target), context()), /^denied/);
    for (const target of ['WEB-01', 'web-01 ', '*', '', 'web-01\n', `w${'e'.repeat(63)}`]) assert.match(refused(request(target), context()), /^invalid/);
  });
});

describe('a permit', () => {
  const permit = allowed(request(), context());

  it('holds what was decided and can not be changed', () => {
    assert.deepEqual({ ...permit }, { client: 'agent-01', environment: 'demo', script: REPORT, target: 'web-01', arguments: { limit: 80 }, warrantId: 'w1', decidedAt: NOW, end: 2_000 });
    assert.ok(Object.isFrozen(permit) && Object.isFrozen(permit.arguments));
  });

  it('does not follow a later change of the request', () => {
    const input = request();
    const decided = allowed(input, context());
    input.target = 'db-01';
    input.arguments.limit = 1;
    assert.deepEqual([decided.target, decided.arguments], ['web-01', { limit: 80 }]);
  });

  it('ends with the warrant or the session, whichever is first', () => {
    const endOf = (session: End, ...warrants: End[]) =>
      allowed(request(), context({ session: { state: 'open', end: session }, warrants: warrants.map((end, index) => warrant(`w${index}`, [allowance('web-01')], { end })) }));
    assert.equal(endOf(9_000, 2_000).end, 2_000);
    assert.equal(endOf(1_500, 2_000).end, 1_500);
    assert.equal(endOf('never', 2_000).end, 2_000);
    assert.equal(endOf(9_000, 'never').end, 9_000);
    assert.equal(endOf('never', 'never').end, 'never');
    // Of several warrants that cover it, the last to end counts, wherever it stands.
    for (const [ends, best] of [[[2_000, 5_000, 3_000], 'w1'], [[2_000, 'never', 5_000], 'w1'], [['never', 5_000], 'w0'], [[5_000, 5_000], 'w0']] as [End[], string][]) {
      assert.equal(endOf('never', ...ends).warrantId, best);
    }
  });

  it('is not fooled by a copy, a clone or a look-alike', () => {
    const copies: unknown[] = [{ ...permit }, structuredClone(permit), JSON.parse(JSON.stringify(permit)), Object.create(permit), null, 'permit'];
    assert.equal(isPermit(permit), true);
    assert.deepEqual(copies.filter(isPermit), []);
    // @ts-expect-error: a copy is not a permit
    const copy: Permit = { ...permit };
    assert.equal(isPermit(copy), false);
  });
});
