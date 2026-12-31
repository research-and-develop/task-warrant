/** How a person reads the log. The wording may change, what must be in it may not. */
import assert from 'node:assert/strict';
import { it } from 'node:test';

import type { AuditLine } from '../../../src/audit/index.ts';
import { auditText } from '../../../src/cli/audit-text.ts';

const at = '2026-12-29T09:00:00.000Z';
const later = '2026-12-29T09:00:01.500Z';
const job: Extract<AuditLine, { readonly kind: 'job' }> = {
  ...{ kind: 'job' as const, job_id: 'j-1', plan_id: 'p-1', client: 'a', environment: 'demo', script: 'disk-report', checksum: 'abc'.repeat(20), target: 'web-01', warrant: 'w-1' },
  ...{ started: at, ended: later, status: 'succeeded' as const, problem: null, exit_code: 0, returned: later },
};
const refusal = { kind: 'refusal', client: 'b', call: 'plan', reason: 'target_not_covered', script: 'disk-report', target: 'web-99', count: 1, first: at, last: later } as const;

const cases: readonly [AuditLine, string][] = [
  [job, `${at}  a  disk-report (abcabcabcabc) on web-01: succeeded after 1.5 s  job j-1`],
  [{ ...job, status: 'failed', problem: 'timed_out', returned: null }, `${at}  a  disk-report (abcabcabcabc) on web-01: failed (timed out) after 1.5 s; something of it MAY STILL RUN  job j-1`],
  [{ ...job, status: 'failed', problem: 'exit_code', exit_code: 3 }, `${at}  a  disk-report (abcabcabcabc) on web-01: failed (exit code 3) after 1.5 s  job j-1`],
  [{ ...job, script: 'host.disk_usage', checksum: null, exit_code: null }, `${at}  a  host.disk_usage on web-01: succeeded after 1.5 s  job j-1`],
  [{ ...job, status: 'no_end_recorded', ended: null, returned: null }, `${at}  a  disk-report (abcabcabcabc) on web-01: no end recorded: it is running, or nobody knows what became of it  job j-1`],
  [refusal, `${later}  b  refused plan: target not covered, disk-report on web-99`],
  [{ ...refusal, script: null, target: null, count: 7 }, `${later}  b  refused plan: target not covered, 7 times since ${at}`],
  [{ kind: 'event', at, event: 'service_started' }, `${at}  service started`],
  [{ kind: 'event', at, event: 'session_opened', until: later, warrants: ['w-1', 'w-2'], agents: ['a', 'b'], factor: 'code' }, `${at}  session opened for a, b, until ${later}, signed in with a code`],
  [{ kind: 'event', at, event: 'session_opened', until: later, warrants: ['w-1', 'w-2'], agents: null, factor: null }, `${at}  session opened for w-1, w-2, until ${later}`],
  [{ kind: 'event', at, event: 'session_opened', until: 'never', warrants: [], agents: [], factor: 'none' }, `${at}  session opened for nobody, without an end, without a second factor`],
  [{ kind: 'event', at, event: 'sign_in_changed', what: 'second_factor_off' }, `${at}  second factor turned OFF`],
  [{ kind: 'event', at, event: 'sign_in_failed', reason: 'wrong_password', count: 1, first: at }, `${at}  sign-in refused: wrong password`],
  [{ kind: 'event', at: later, event: 'sign_in_failed', reason: 'wrong_code', count: 4, first: at }, `${later}  sign-in refused: wrong code WITH THE RIGHT PASSWORD, 4 times since ${at}`],
  [{ kind: 'event', at, event: 'session_closed', why: 'locked' }, `${at}  session locked`],
  [{ kind: 'event', at, event: 'session_closed', why: 'ended' }, `${at}  session ended by itself`],
  [{ kind: 'event', at, event: 'entries_lost', count: 3 }, `${at}  3 entries could not be recorded before this`],
];
for (const [line, text] of cases) it(text.slice(26, 90), () => { assert.equal(auditText(line), text); });
