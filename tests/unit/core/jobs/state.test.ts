import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { isFinal, type JobEvent, type JobState, nextState } from '../../../../src/core/jobs/state.ts';

const result = { a: 1 };
const states: readonly JobState[] = [{ status: 'running' }, { status: 'cancelling' }, { status: 'succeeded', result }, { status: 'failed', code: 'timed_out' }, { status: 'cancelled' }];
const events: readonly JobEvent[] = [{ type: 'finished', result }, { type: 'failed', code: 'target_failed' }, { type: 'stop' }, { type: 'stopped' }];

/** Rows: the state before. Columns: finished, failed, stop, stopped. */
const TABLE: Readonly<Record<string, readonly string[]>> = {
  running: ['succeeded', 'failed', 'cancelling', 'cancelled'],
  cancelling: ['cancelled', 'cancelled', 'cancelling', 'cancelled'],
  succeeded: ['succeeded', 'succeeded', 'succeeded', 'succeeded'],
  failed: ['failed', 'failed', 'failed', 'failed'],
  cancelled: ['cancelled', 'cancelled', 'cancelled', 'cancelled'],
};

describe('nextState', () => {
  it('follows the table for every state and event', () => {
    for (const state of states) assert.deepEqual(events.map((event) => nextState(state, event).status), TABLE[state.status], state.status);
  });

  it('keeps a final state as it is, and the details of a new one', () => {
    for (const state of states.filter(isFinal)) for (const event of events) assert.equal(nextState(state, event), state);
    assert.deepEqual(nextState({ status: 'running' }, { type: 'finished', result }), { status: 'succeeded', result });
    assert.deepEqual(nextState({ status: 'running' }, { type: 'failed', code: 'timed_out' }), { status: 'failed', code: 'timed_out' });
  });
});
