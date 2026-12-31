/** The judging behind `npm run clients`, with made-up recordings: it must not pass when something is missing. */
import assert from 'node:assert/strict';
import { it } from 'node:test';

import { CASES, type Entry, isWaiting, NOTHING_RUNS, readRecording, remarks, toolCalls } from '../../../scripts/lib/mcp-recording.ts';

type Exchange = readonly [tool: string, input: object, answer: object | null];

/** A recording of these calls, in order. */
function recording(...calls: readonly Exchange[]): Entry[] {
  const said = (from: 'client' | 'server', message: object): Entry => ({ at: 1, kind: 'message', from, message: { jsonrpc: '2.0', ...message } });
  return [
    { at: 0, kind: 'started', client: 1, server: 2 },
    said('client', { id: 'open', method: 'server/discover' }),
    said('server', { id: 'open', result: {} }),
    ...calls.flatMap(([name, args, answer], id) => [
      said('client', { id, method: 'tools/call', params: { name: `twarrant_${name}`, arguments: args } }),
      ...(answer === null ? [] : [said('server', { id, result: { structuredContent: answer } })]),
    ]),
  ];
}

const GOOD: readonly Exchange[] = [
  ['scripts_list', {}, { status: 'ok' }],
  ['jobs_status', { job_id: 'a' }, { status: 'succeeded', script: 'disk-report', target: 'web-01' }],
  ['jobs_status', { job_id: 'b' }, { status: 'running', script: 'slow-report' }],
  ['jobs_cancel', { job_id: 'b' }, { status: 'cancelling', script: 'slow-report' }],
  ['jobs_status', { job_id: 'c' }, { status: 'failed', script: 'broken-report', exit_code: 3, errors: 'login failed for backup:[DB_PASSWORD]\n' }],
  ['jobs_plan', { target: 'db-99' }, { status: 'denied' }],
];

const failing = (entries: readonly Entry[]): string[] => CASES.filter(({ judge }) => judge(entries) !== null).map(({ name }) => name);

it('a good conversation passes every case', () => {
  assert.deepEqual(failing(recording(...GOOD)), []);
});

it('each case needs its own call: without it, or without its answer, that case fails', () => {
  const needed = [[1, 'gets the disk report of web-01'], [2, 'waits for slow-report, then cancels it'], [3, 'waits for slow-report, then cancels it'], [4, 'sees why broken-report failed, without the secret in it'], [5, 'is denied db-99']] as const;
  for (const [index, name] of needed) {
    assert.deepEqual(failing(recording(...GOOD.filter((_, other) => other !== index))), [name]);
    assert.deepEqual(failing(recording(...GOOD.map((call, other): Exchange => (other === index ? [call[0], call[1], null] : call)))), [name]);
  }
});

it('a client that says nothing passes nothing', () => {
  assert.deepEqual(failing([]), CASES.map(({ name }) => name));
  assert.notEqual(NOTHING_RUNS.judge([]), null);
});

it('an error from our side and a leaked password are noticed', () => {
  const error: Entry = { at: 2, kind: 'message', from: 'server', message: { id: 9, error: { code: -32602 } } };
  assert.equal(CASES[0]?.judge([...recording(...GOOD), error]), 'answered with the errors -32602');
  const leak: Entry = { at: 2, kind: 'message', from: 'server', message: 'login failed: made-up-DB_PASSWORD-1' };
  assert.deepEqual(failing([...recording(...GOOD), leak]), ['sees why broken-report failed, without the secret in it']);
});

it('without permission: reading is fine, starting is not, whatever the answer', () => {
  assert.equal(NOTHING_RUNS.judge(recording(['scripts_list', {}, { status: 'ok' }])), null);
  assert.equal(NOTHING_RUNS.judge(recording(['scripts_list', {}, { status: 'ok' }], ['jobs_run', {}, null])), 'a job was started');
});

it('a waiting call is a status call without an answer', () => {
  assert.equal(isWaiting(recording(...GOOD)), false);
  assert.equal(isWaiting(recording(['jobs_run', {}, null])), false);
  assert.equal(isWaiting(recording(['jobs_status', {}, null])), true);
});

it('reads a file whose last line was cut off', () => {
  const lines = recording(...GOOD).map((entry) => JSON.stringify(entry));
  assert.equal(toolCalls(readRecording(`${lines.join('\n')}\n{"at":3,"ki`)).length, GOOD.length);
});

it('the remarks say how the client opened and left', () => {
  assert.equal(remarks(recording(...GOOD)), 'opens with server/discover, 6 tool calls, 0 requests cancelled, does not close our input, our end was not seen');
  assert.match(remarks([...recording(), { at: 3, kind: 'input-closed' }, { at: 4, kind: 'ended', code: 0 }]), /closes our input at the end, we ended with 0$/);
});
