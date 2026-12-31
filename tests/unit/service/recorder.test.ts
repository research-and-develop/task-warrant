/** What happens to entries that the journal can't take, now or at all. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { JournalEntry, JournalEvent } from '../../../src/core/journal/events.ts';
import { Recorder } from '../../../src/service/recorder.ts';
import { planned, setUp, settle } from './fakes.ts';

const facts = { job: 'j-1', client: 'a', script: 'disk-report', checksum: 'a'.repeat(64), target: 'web-01' };
const start: JournalEvent = { type: 'job-started', plan: 'p-1', environment: 'test', warrantId: 'w-1', ...facts };
const end: JournalEvent = { type: 'job-ended', status: 'succeeded', problem: null, exitCode: 0, returned: true, ...facts };
const back: JournalEvent = { type: 'job-returned', ...facts };
const refusal: JournalEvent = { type: 'refused', client: 'a', call: 'run', reason: 'busy' };

function recorderWith() {
  const kept: JournalEntry[] = [];
  const state = { answer: 'kept' as 'kept' | 'full' | 'broken', time: 0 };
  const journal = {
    record(entry: JournalEntry): 'kept' | 'full' {
      if (state.answer === 'broken') throw new Error('synthetic-1');
      if (state.answer === 'full' && entry.type === 'job-started') return 'full';
      kept.push(entry);
      return 'kept';
    },
  };
  return { kept, state, recorder: new Recorder(journal, () => state.time) };
}

describe('a journal that fails for a while', () => {
  it('gets the ends of jobs later, with their own time, and the number of all else', () => {
    const { kept, state, recorder } = recorderWith();
    assert.equal(recorder.tryRecord(start), 'kept');
    state.answer = 'broken';
    state.time = 5;
    for (const event of [end, back, refusal, refusal]) recorder.note(event);
    assert.equal(recorder.tryRecord(start), 'lost');
    assert.equal(recorder.lost, 5);
    state.answer = 'kept';
    state.time = 9;
    recorder.note(refusal);
    assert.deepEqual(kept.slice(1), [{ at: 9, ...refusal }, { at: 5, ...end }, { at: 5, ...back }, { at: 9, type: 'entries-lost', count: 3 }]);
    assert.equal(recorder.lost, 3, 'the ends are not lost any more');
    recorder.note(refusal);
    assert.equal(kept.length, 6, 'and nothing is said twice');
  });
});

it('an end that still can not be written stays owed, and is tried again', () => {
  const kept: string[] = [];
  let refuses = true;
  const recorder = new Recorder({ record: ({ type }) => { if (refuses && type === 'job-ended') throw new Error('synthetic-1'); kept.push(type); return 'kept'; } }, () => 0);
  recorder.note(end);
  recorder.note(refusal);
  assert.deepEqual([kept, recorder.lost], [['refused'], 1]);
  refuses = false;
  recorder.note(refusal);
  assert.deepEqual([kept, recorder.lost], [['refused', 'refused', 'job-ended'], 0]);
});

it('a full share is no loss, and is counted by client until a job starts again', () => {
  const { kept, state, recorder } = recorderWith();
  state.answer = 'full';
  for (const client of ['a', 'a', 'b']) assert.equal(recorder.tryRecord({ ...start, client }), 'full');
  assert.deepEqual([recorder.full, recorder.lost, kept.length], [2, 0, 0]);
  state.answer = 'kept';
  assert.equal(recorder.tryRecord(start), 'kept');
  assert.equal(recorder.full, 1);
});

describe('through the service', () => {
  it('a client with a full share starts nothing, and the refusal is recorded', () => {
    const entries: JournalEntry[] = [];
    const { client, target, operator } = setUp({ record: (entry) => (entry.type === 'job-started' ? 'full' : void entries.push(entry)) });
    assert.deepEqual(client.run(planned(client)), { status: 'unavailable', reason: 'not_recorded' });
    assert.equal(target.calls.length, 0);
    assert.deepEqual(entries.at(-1), { at: entries.at(-1)?.at, type: 'refused', client: entries.at(-1)?.type === 'refused' ? 'agent-01' : '', call: 'run', reason: 'log-full' });
    assert.deepEqual([operator.view().logFull, operator.view().unrecorded], [1, 0]);
  });

  it('a time limit is said as such, and the start names the plan', async () => {
    const { client, runtime, target, entries } = setUp();
    const plan = planned(client);
    client.run(plan);
    await runtime.advance(100);
    target.last.end();
    await settle();
    const seen = entries.slice(1).map((entry) => ('problem' in entry ? [entry.type, entry.problem, entry.returned] : 'plan' in entry ? [entry.type, entry.plan] : [entry.type]));
    assert.deepEqual(seen, [['job-started', plan.plan_id], ['job-ended', 'timed_out', true]]);
  });

  it('a job that never got to its target counts as returned', () => {
    const entries: JournalEntry[] = [];
    const { client, operator } = setUp({ record: (entry) => { entries.push(entry); if (entry.type === 'job-started') void operator.lock(); } });
    client.run(planned(client));
    const last = entries.at(-1);
    assert.ok(last?.type === 'job-ended' && last.returned && last.status === 'cancelled');
  });
});
