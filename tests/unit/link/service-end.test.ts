/** The service's end against bytes that our own programs would never send, and the operator's two calls. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { systemClock } from '../../../src/cli/clock.ts';
import type { OperatorDesk } from '../../../src/core/operator/desk.ts';
import { waitingSide } from '../../../src/core/jobs/waiting.ts';
import { askLock, askSummary, type BytesEvents, FORMAT, type OperatorCalls, Quota, serveAgent, serveOperator } from '../../../src/link/index.ts';
import { clockOf, setUp as setUpService, settle } from '../service/fakes.ts';
import { inMemory } from './support.ts';

const caller = () => ({ isWelcome: () => true, quota: new Quota({ pace: { burst: 10_000, perSecond: 1 }, callsInProgress: 100 }, () => 0) });

/** Speaks to one end line by line, and keeps what comes back. */
function raw(serve: (bytes: { write(bytes: Uint8Array): Promise<void>; close(): void }) => BytesEvents) {
  const seen = { text: '', closed: 0 };
  const end = serve({ write: (bytes) => { seen.text += Buffer.from(bytes).toString(); return Promise.resolve(); }, close: () => { seen.closed += 1; } });
  const say = async (text: string | Uint8Array) => {
    end.bytes(typeof text === 'string' ? Buffer.from(text) : text);
    await settle();
  };
  return { seen, say, end };
}

function agent() {
  const service = setUpService();
  return { ...service, ...raw((bytes) => serveAgent(bytes, caller(), waitingSide(service.client, clockOf(service.runtime)))) };
}

const HELLO = `{"format":${FORMAT}}\n`;
const SUMMARY = { status: 'open', until: 'never', agents: 2, running: 1, waiting: 0, unconfirmed: 0, unrecorded: 0, log_full: 0, sign_in: 'unknown', second_factor: 'off', app: 'on', page: 'unknown', format: FORMAT } as const;

/** For tests in which nobody signs in. */
const noDesk = {} as OperatorDesk;

function operator(calls: Partial<OperatorCalls> = {}) {
  const asked: string[] = [];
  const all: OperatorCalls = {
    summary: () => { asked.push('summary'); return SUMMARY; },
    lock: () => { asked.push('lock'); return Promise.resolve({ status: 'locked', unconfirmed: 0 }); },
    servers: () => ({ status: 'locked' }),
    ...calls,
  };
  return { asked, serve: (bytes: Parameters<typeof serveOperator>[0]) => serveOperator(bytes, caller(), all, noDesk) };
}

describe('an agent', () => {
  it('is greeted, asks, and can leave a chunk anywhere', async () => {
    const { seen, say } = agent();
    for (const byte of Buffer.from(`${HELLO}{"id":7,"call":"plan","input":{}}\n`)) await say(Uint8Array.of(byte));
    const [hello, answer] = seen.text.trimEnd().split('\n').map((line) => JSON.parse(line) as { id?: number; answer?: { status: string } });
    assert.deepEqual([hello, answer?.id, answer?.answer?.status, seen.closed], [{ format: FORMAT }, 7, 'invalid', 0]);
  });

  it('of another version is told so, and closed', async () => {
    for (const format of [FORMAT + 1, 999]) {
      const { seen, say } = agent();
      await say(`{"format":${format}}\n{"id":1,"call":"scripts","input":{}}\n`);
      assert.deepEqual([seen.text, seen.closed], ['{"refused":"version"}\n', 1]);
    }
  });

  it('has five calls; the operator\'s are none of them', async () => {
    for (const call of ['lock', 'summary', 'open', 'view', 'unlock', 'constructor', '__proto__', 'close', '']) {
      const { seen, say, client } = agent();
      await say(`${HELLO}${JSON.stringify({ id: 1, call, input: {} })}\n`);
      assert.deepEqual([seen.text, seen.closed], [HELLO, 1], call);
      assert.equal(client.scripts({}).status, 'ok', 'still open');
    }
  });

  it('is cut off after anything else, and nothing after it is heard', async () => {
    const good = '{"id":9,"call":"scripts","input":{}}\n';
    const bad = [
      ...['x\n', '[]\n', 'null\n', '{}\n', '{"id":1}\n', '{"id":1,"call":"scripts"}\n', '{"id":0,"call":"scripts","input":{}}\n', '{"id":"1","call":"scripts","input":{}}\n'],
      ...['{"id":1,"id":2,"call":"scripts","input":{}}\n', '{"id":1,"call":"scripts","input":{},"client":"agent-02"}\n', '{"withdraw":0}\n', '{"withdraw":1,"id":1}\n', HELLO],
      `{"id":1,"call":"plan","input":${'['.repeat(41)}${']'.repeat(41)}}\n`,
      `${' '.repeat(256 * 1024 + 1)}\n`,
    ];
    for (const line of bad) {
      let carriedOut = 0;
      const side = { ...waitingSide(SERVICE.client, systemClock), scripts: () => { carriedOut += 1; return Promise.resolve({ status: 'locked' } as const); } };
      const { seen, say } = raw((bytes) => serveAgent(bytes, caller(), side));
      await say(HELLO);
      await say(line + good);
      assert.deepEqual([seen.text, seen.closed, carriedOut], [HELLO, 1, 0], line.slice(0, 60));
    }
    const { seen, say } = agent();
    await say(Uint8Array.of(0xff, 0x0a));
    await say(HELLO);
    assert.deepEqual([seen.text, seen.closed], ['', 1]);
  });

  it('cannot use an id twice at the same time, but again after it was withdrawn', async () => {
    const { seen, say, runtime, client } = agent();
    const plan = client.plan({ script: 'disk-report', target: 'web-01', arguments: { limit: 80 } });
    const job = client.run({ plan_id: plan.status === 'planned' ? plan.plan_id : '' });
    const wait = `{"id":1,"call":"status","input":{"job_id":"${'job_id' in job ? job.job_id : ''}"}}\n`;
    await say(`${HELLO}${wait}{"withdraw":1}\n{"withdraw":5}\n${wait}`);
    assert.deepEqual([seen.text, seen.closed], [HELLO, 0]);
    await say(wait);
    assert.equal(seen.closed, 1);
    assert.equal(runtime.waiting, 1, 'nobody waits any more; only the time limit of the job is left');
  });

  it('can use an id again once it was answered', async () => {
    const { seen, say } = agent();
    await say(HELLO);
    for (let count = 0; count < 3; count++) await say('{"id":1,"call":"plan","input":{}}\n');
    assert.deepEqual([seen.text.split('\n').length, seen.closed], [5, 0]);
  });

  it('who asks and never reads is cut off, before it costs much memory', async () => {
    const service = setUpService();
    let [written, closed] = [0, 0];
    const never = { write: (bytes: Uint8Array) => { written += bytes.length; return new Promise<void>(() => {}); }, close: () => { closed += 1; } };
    const end = serveAgent(never, caller(), waitingSide(service.client, clockOf(service.runtime)));
    end.bytes(Buffer.from(HELLO));
    let asked = 0;
    for (; asked < 90_000 && closed === 0; asked++) {
      end.bytes(Buffer.from(`{"id":${asked + 1},"call":"scripts","input":{}}\n`));
      await settle();
    }
    assert.ok(closed === 1 && asked > 1_000 && written < 100, `${asked} questions, ${closed} closed`);
  });

  it('never makes it throw, whatever comes', async () => {
    const pieces = ['{', '}', '"', ':', ',', '1', '[', ']', 'id', 'call', 'input', '\n', 'plan', '\\u0000', '\u{1f600}', HELLO, '{"id":1,"call":"scripts","input":{}}\n', '{"withdraw":1}\n'];
    let seed = 7;
    const random = (max: number) => { seed = (seed * 48_271) % 2_147_483_647; return seed % max; };
    for (let run = 0; run < 3_000; run++) {
      const { end } = raw((bytes) => serveAgent(bytes, caller(), waitingSide(SERVICE.client, systemClock)));
      const text = Buffer.from(Array.from({ length: random(12) }, () => pieces[random(pieces.length)] ?? '').join(''));
      if (text.length > 0 && random(3) === 0) text[random(text.length)] = random(256);
      end.bytes(Buffer.from(HELLO));
      end.bytes(text);
      end.closed();
    }
  });
});

const SERVICE = setUpService();

describe('the operator', () => {
  it('asks without a greeting, and the words never change', async () => {
    const { serve, asked } = operator();
    const { seen, say } = raw(serve);
    await say('{"id":1,"call":"lock","input":{}}\n{"id":2,"call":"summary","input":{}}\n');
    assert.deepEqual(asked, ['lock', 'summary']);
    assert.equal(seen.text, '{"id":1,"answer":{"status":"locked","unconfirmed":0}}\n{"id":2,"answer":{"status":"open","until":"never","agents":2,"running":1,"waiting":0,"unconfirmed":0,"unrecorded":0,"log_full":0,"sign_in":"unknown","second_factor":"off","app":"on","page":"unknown","format":4}}\n');
  });

  it('has no call that gives anything away', async () => {
    for (const call of ['open', 'unlock', 'run', 'plan', 'add_client', 'view']) {
      const { seen, say } = raw(operator().serve);
      await say(`${JSON.stringify({ id: 1, call, input: {} })}\n`);
      assert.deepEqual([seen.text, seen.closed], ['', 1], call);
    }
  });

  it('gets both answers through both ends, also from a service that says more than today', async () => {
    const { connect, wires } = inMemory(operator().serve);
    assert.deepEqual(await askSummary(connect, systemClock), { ok: true, answer: SUMMARY });
    await settle();
    assert.equal(wires[0]?.isOpen(), false, 'nothing stays open after the answer');
    const newer = operator({ lock: () => Promise.resolve({ status: 'locked', unconfirmed: 3, more: 'later' } as never), summary: () => ({ ...SUMMARY, status: 'locked', until: null, mode: 'x' }) as never });
    const later = inMemory(newer.serve).connect;
    assert.deepEqual(await askLock(later, systemClock, 0), { ok: true, answer: { status: 'locked', unconfirmed: 3 } });
    assert.deepEqual(await askSummary(later, systemClock), { ok: true, answer: { ...SUMMARY, status: 'locked', until: null } });
    const { log_full: _, sign_in: _in, second_factor: _factor, app: _app, page: _page, ...before } = { ...SUMMARY, log_full: 5 };
    const older = inMemory(operator({ summary: () => before as never }).serve).connect;
    assert.deepEqual(await askSummary(older, systemClock), { ok: true, answer: SUMMARY }, 'from before there was a log');
  });

  it('can always lock, however often the status was asked for', async () => {
    const quota = new Quota({ pace: { burst: 2, perSecond: 1 }, callsInProgress: 1 }, () => 0);
    const { asked } = operator();
    const calls: OperatorCalls = { servers: () => assert.fail(), summary: () => SUMMARY, lock: () => { asked.push('lock'); return Promise.resolve({ status: 'locked', unconfirmed: 0 }); } };
    const { connect } = inMemory((bytes) => serveOperator(bytes, { quota, isWelcome: () => true }, calls, noDesk));
    for (let count = 0; count < 5; count++) await askSummary(connect, systemClock);
    assert.deepEqual(await askSummary(connect, systemClock), { ok: false, reason: 'no_answer' });
    for (let count = 0; count < 3; count++) assert.equal((await askLock(connect, systemClock, 0)).ok, true);
    assert.equal(asked.length, 3);
  });

  it('gives back no place in the quota that a lock never took', async () => {
    const quota = new Quota({ pace: { burst: 100, perSecond: 1 }, callsInProgress: 1 }, () => 0);
    const { connect } = inMemory((bytes) => serveOperator(bytes, { quota, isWelcome: () => true }, { servers: () => assert.fail(), summary: () => SUMMARY, lock: () => Promise.resolve({ status: 'locked', unconfirmed: 0 }) }, noDesk));
    for (let count = 0; count < 3; count++) await askLock(connect, systemClock, 0);
    assert.deepEqual([quota.enter(), quota.enter()], [true, false]);
  });

  it('asks for the lock again when the answer was lost', async () => {
    const { runtime } = setUpService();
    let tries = 0;
    const lock = () => { tries += 1; return tries < 3 ? Promise.reject(new Error('lost')) : Promise.resolve({ status: 'locked', unconfirmed: 0 } as const); };
    const answer = askLock(inMemory(operator({ lock }).serve).connect, clockOf(runtime), 30_000);
    for (let count = 0; count < 5; count++) { await settle(); await runtime.advance(100); }
    assert.deepEqual([await answer, tries], [{ ok: true, answer: { status: 'locked', unconfirmed: 0 } }, 3]);
  });

  it('is never told "locked" without an answer that says so', async () => {
    const { runtime } = setUpService();
    const clock = clockOf(runtime);
    for (const wrong of [{}, { status: 'open', unconfirmed: 0 }, { status: 'locked' }, { status: 'locked', unconfirmed: -1 }]) {
      const { connect } = inMemory(operator({ lock: () => Promise.resolve(wrong as never) }).serve);
      assert.deepEqual(await askLock(connect, clock, 0), { ok: false, reason: 'no_answer' }, JSON.stringify(wrong));
    }
    const silent = askLock(inMemory(operator({ lock: () => new Promise(() => {}) }).serve).connect, clock, 0);
    await settle();
    await runtime.advance(15_000);
    assert.deepEqual(await silent, { ok: false, reason: 'no_answer' });
    for (const reason of ['not_running', 'not_accepted'] as const) assert.deepEqual(await askLock(() => Promise.resolve({ ok: false, reason }), clock, 1_000), { ok: false, reason });
  });
});
