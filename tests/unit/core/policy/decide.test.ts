import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { diskUsage } from '../../../../src/core/operations/disk-usage.ts';
import type { Operation } from '../../../../src/core/operations/operation.ts';
import { type Context, decide, isPermit, type Permit } from '../../../../src/core/policy/decide.ts';
import type { End } from '../../../../src/core/policy/end.ts';
import type { Session } from '../../../../src/core/policy/session.ts';
import { type Allowance, coversArguments, type Warrant } from '../../../../src/core/policy/warrant.ts';

const NOW = 1_000;
const inode: Operation = { ...diskUsage, name: 'host.inode_usage' };

const allowance = (target: string, mount: string, operation = diskUsage.name): Allowance => ({ operation, targets: [target], arguments: { mount: [mount] } });
const warrant = (id: string, allows: readonly Allowance[], change: Partial<Warrant> = {}): Warrant => ({ id, client: 'agent-01', environment: 'demo', end: 2_000, allows, ...change });
const context = (change: Partial<Context> = {}): Context => ({
  now: NOW,
  session: { state: 'open', end: 9_000 },
  client: 'agent-01',
  environment: 'demo',
  warrants: [warrant('w1', [allowance('web-01', '/')])],
  operations: [diskUsage, inode],
  ...change,
});
const request = (target = 'web-01', mount: unknown = '/', operation = diskUsage.name) => ({ operation, target, arguments: { mount } });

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
      ...['agent-01 demo host.disk_usage web-01 / 2000', 'agent-01 demo host.disk_usage web-02 /var 2000'],
      ...['agent-02 demo host.inode_usage web-01 / 3000', 'agent-01 live host.disk_usage web-01 /var 3000'],
    ]);
    const warrants = [
      warrant('w1', [allowance('web-01', '/'), allowance('web-02', '/var')]),
      warrant('w2', [allowance('web-01', '/', inode.name)], { client: 'agent-02', end: 3_000 }),
      warrant('w3', [allowance('web-01', '/var')], { environment: 'live', end: 3_000 }),
    ];
    let yes = 0;
    let no = 0;
    for (const [session, openAt] of sessions)
      for (const now of [0, 1_999, 2_000, 2_499, 2_500, 2_999, 3_000])
        for (const client of ['agent-01', 'agent-02', 'agent-03'])
          for (const environment of ['demo', 'live'])
            for (const operation of [diskUsage.name, inode.name, 'host.unknown'])
              for (const target of ['web-01', 'web-02', 'web-03'])
                for (const mount of ['/', '/var', '/etc']) {
                  const key = `${client} ${environment} ${operation} ${target} ${mount}`;
                  const expected = openAt(now) && [2_000, 3_000].some((end) => covered.has(`${key} ${end}`) && now < end);
                  const decision = decide(request(target, mount, operation), context({ session, now, client, environment, warrants }));
                  assert.equal(decision.allowed, expected, `${key} at ${now}, session ${JSON.stringify(session)}`);
                  if (expected) yes += 1;
                  else no += 1;
                }
    // 2 grants until 2000 at 2 of the times, 2 until 3000: at 6 times without an end, at 4 before 2500.
    assert.deepEqual([yes, no], [2 * 2 * 2 + 2 * (6 + 4), 3 * 7 * 3 * 2 * 3 * 3 * 3 - 28]);
  });

  it('never puts a request together from two grants', () => {
    const halves = [allowance('web-01', '/'), allowance('web-02', '/var')];
    for (const warrants of [[warrant('w1', halves)], halves.map((half, index) => warrant(`w${index}`, [half]))]) {
      assert.equal(refused(request('web-01', '/var'), context({ warrants })), 'denied: arguments-not-covered');
    }
  });

  it('tells the operator the reason, and the client only the status', () => {
    assert.equal(refused(request('web-02'), context()), 'denied: target-not-covered');
    assert.equal(refused(request('web-01', '/var'), context()), 'denied: arguments-not-covered');
    assert.equal(refused(request('web-01', '/', inode.name), context()), 'denied: operation-not-covered');
    assert.equal(refused(request(), context({ operations: [] })), 'denied: operation-unknown');
    assert.equal(refused(request(), context({ session: { state: 'locked' } })), 'locked: session-not-open');
    assert.equal(refused(request('web-01', 7), context()), 'invalid: malformed-arguments');
    assert.equal(refused({ ...request(), force: true }, context()), 'invalid: malformed-request');
    const decision = decide(request('web-02'), context());
    assert.ok(!decision.allowed);
    assert.deepEqual(decision.answer, { status: 'denied' });
    assert.equal(decision.request?.target, 'web-02');
    const malformed = decide({ ...request(), force: true }, context());
    assert.equal(!malformed.allowed && malformed.request, null);
  });

  it('allows nothing when a time is broken or missing', () => {
    const broken = [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, undefined, null, '9000', 'forever'] as unknown as End[];
    for (const end of broken) {
      assert.match(refused(request(), context({ session: { state: 'open', end } })), /^locked/);
      assert.match(refused(request(), context({ warrants: [warrant('w1', [allowance('web-01', '/')], { end })] })), /^denied/);
    }
    for (const now of [Number.NaN, Number.NEGATIVE_INFINITY]) {
      const endless = context({ now, session: { state: 'open', end: 'never' }, warrants: [warrant('w1', [allowance('web-01', '/')], { end: 'never' })] });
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

  it('needs every argument to be allowed, not just one', () => {
    const both: Allowance = { operation: 'x.y', targets: [], arguments: { mount: ['/'], unit: ['kb'] } };
    assert.equal(coversArguments(both, { mount: '/', unit: 'kb' }), true);
    assert.equal(coversArguments(both, { mount: '/', unit: 'mb' }), false);
    assert.equal(coversArguments(both, { mount: '/var', unit: 'kb' }), false);
  });

  it('denies when a restriction is missing, misspelled or names nothing', () => {
    const restrictions: readonly Allowance['arguments'][] = [{}, { mounts: ['/'] }, { mount: ['/'], mounts: ['/'] }, { mount: [] }];
    for (const restriction of restrictions) {
      const warrants = [warrant('w1', [{ operation: diskUsage.name, targets: ['web-01'], arguments: restriction }])];
      assert.equal(refused(request(), context({ warrants })), 'denied: arguments-not-covered');
    }
  });

  it('finds nothing by accident under names every object has', () => {
    const warrants = [warrant('w1', [{ operation: diskUsage.name, targets: [], arguments: {} }])];
    for (const target of ['constructor', 'valueof']) assert.equal(refused(request(target), context({ warrants })), 'denied: target-not-covered');
    assert.match(refused(request('__proto__'), context()), /^invalid/);
    assert.match(refused(JSON.parse('{"operation":"host.disk_usage","target":"web-01","arguments":{"mount":"/"},"__proto__":{}}'), context()), /^invalid/);
  });

  it('allows nothing when a list of a warrant is a text that happens to contain the value', () => {
    const texts = [{ targets: 'web-01-old' }, { arguments: { mount: '/var' } }] as unknown as Partial<Allowance>[];
    for (const wrong of texts) assert.throws(() => decide(request(), context({ warrants: [warrant('w1', [{ ...allowance('web-01', '/'), ...wrong }])] })), TypeError);
  });

  it('compares names exactly', () => {
    for (const target of ['web-0', 'web-011', 'web.01']) assert.match(refused(request(target), context()), /^denied/);
    for (const target of ['WEB-01', 'web-01 ', '*', '', 'web-01\n', `w${'e'.repeat(63)}`]) assert.match(refused(request(target), context()), /^invalid/);
  });
});

describe('a permit', () => {
  const permit = allowed(request(), context());

  it('holds what was decided and can not be changed', () => {
    assert.deepEqual({ ...permit }, { client: 'agent-01', environment: 'demo', operation: 'host.disk_usage', target: 'web-01', arguments: { mount: '/' }, warrantId: 'w1', decidedAt: NOW, end: 2_000 });
    assert.ok(Object.isFrozen(permit) && Object.isFrozen(permit.arguments));
  });

  it('does not follow a later change of the request', () => {
    const input = request();
    const decided = allowed(input, context());
    input.target = 'db-01';
    input.arguments.mount = '/etc';
    assert.deepEqual([decided.target, decided.arguments], ['web-01', { mount: '/' }]);
  });

  it('ends with the warrant or the session, whichever is first', () => {
    const endOf = (session: End, ...warrants: End[]) =>
      allowed(request(), context({ session: { state: 'open', end: session }, warrants: warrants.map((end, index) => warrant(`w${index}`, [allowance('web-01', '/')], { end })) }));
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
