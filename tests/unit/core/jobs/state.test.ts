import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { endOf, isFinal, lostEnd, type StopReason } from '../../../../src/core/jobs/state.ts';
import type { ScriptRun } from '../../../../src/core/scripts/ended.ts';

type Ended = Exclude<ScriptRun, { readonly ended: 'not_started' }>;
const run = (ended: Ended['ended'], change: Partial<Ended> = {}): Ended => ({ ended, exitCode: null, output: 'o', errors: 'e', isAllGone: true, isRemoved: true, ...change });
const left = { exit_code: null, output: 'o', errors: 'e', may_still_run: false };
const nothing = { exit_code: null, output: '', errors: '', may_still_run: false };

/** Rows: how it ended. Columns: nobody stopped it, somebody did, its time was over. */
const TABLE: readonly (readonly [string, ScriptRun, readonly [string, string, string]])[] = [
  ['good', run('by_itself', { exitCode: 0 }), ['succeeded', 'cancelled', 'failed timed_out']],
  ['bad', run('by_itself', { exitCode: 1 }), ['failed exit_code', 'cancelled', 'failed timed_out']],
  ['ended from outside', run('by_itself'), ['failed exit_code', 'cancelled', 'failed timed_out']],
  ['too long', run('timed_out'), ['failed timed_out', 'cancelled', 'failed timed_out']],
  ['too much', run('too_much_output'), ['failed too_much_output', 'cancelled', 'failed timed_out']],
  ['stopped', run('stopped'), ['cancelled', 'cancelled', 'failed timed_out']],
  ['never began', { ended: 'not_started', why: 'no_secret' }, ['failed no_secret', 'cancelled', 'failed timed_out']],
];

describe('the end of a job', () => {
  it('follows the table, for every end and every reason to stop', () => {
    for (const [name, ended, expected] of TABLE) {
      const reasons: readonly (StopReason | null)[] = [null, 'asked', 'late'];
      const said = reasons.map((stop) => endOf(ended, stop, false)).map((state) => (state.status === 'failed' ? `failed ${state.code}` : state.status));
      assert.deepEqual(said, expected, name);
    }
  });

  it('keeps what was printed, the exit code, and whether something may still run', () => {
    assert.deepEqual(endOf(run('by_itself', { exitCode: 0 }), null, false), { status: 'succeeded', ...left, exit_code: 0 });
    assert.deepEqual(endOf(run('by_itself', { exitCode: 0 }), 'asked', false), { status: 'cancelled', ...left, exit_code: 0 });
    assert.deepEqual(endOf(run('stopped', { isAllGone: false }), 'late', false), { status: 'failed', code: 'timed_out', ...left, may_still_run: true });
    assert.deepEqual(endOf({ ended: 'not_started', why: 'copy_damaged' }, null, false), { status: 'failed', code: 'copy_damaged', ...nothing });
  });

  it('of one that logs in says that something may still run on the server, unless it ended by itself', () => {
    const said = (ended: ScriptRun, stop: StopReason | null) => endOf(ended, stop, true).may_still_run;
    assert.deepEqual([said(run('by_itself', { exitCode: 1 }), null), said(run('stopped'), 'asked'), said(run('timed_out'), null), said(run('too_much_output'), null)], [false, true, true, true]);
    assert.equal(said({ ended: 'not_started', why: 'no_login' }, 'asked'), false);
  });

  it('that nobody knows says that something may still run', () => {
    assert.deepEqual(lostEnd('asked'), { status: 'cancelled', ...nothing, may_still_run: true });
    assert.deepEqual(lostEnd('late'), { status: 'failed', code: 'timed_out', ...nothing, may_still_run: true });
    assert.deepEqual(lostEnd(null), { status: 'failed', code: 'internal', ...nothing, may_still_run: true });
  });

  it('is final, and what comes before it is not', () => {
    assert.deepEqual([{ status: 'running' } as const, { status: 'cancelling' } as const, lostEnd(null)].map(isFinal), [false, false, true]);
  });
});
