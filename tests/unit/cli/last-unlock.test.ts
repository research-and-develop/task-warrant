/** What the operator sees before opening: the last unlock, and what came since. */
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { it } from 'node:test';

import { openAuditLog } from '../../../src/audit/index.ts';
import { sayLastUnlock } from '../../../src/cli/last-unlock.ts';
import { localTime } from '../../../src/cli/time-text.ts';
import type { JournalEntry } from '../../../src/core/journal/events.ts';
import { auditFile } from '../../../src/local/index.ts';
import { ended, started } from '../audit/support.ts';
import { temporaryFolder } from '../local/support.ts';
import { scriptedPerson } from './scripted-person.ts';

const AT = Date.now() - 600_000;
const opened = (at = AT, factor: 'passkey' | 'none' = 'passkey'): JournalEntry => ({ at, type: 'session-opened', end: 'never', warrants: ['w'], agents: ['a'], factor });

function says(entries: readonly JournalEntry[] | null, first = ''): readonly string[] {
  const folder = temporaryFolder();
  if (entries !== null) {
    const log = openAuditLog(auditFile(folder), AT);
    for (const entry of entries) log.record(entry);
    log.close();
  }
  if (first !== '') writeFileSync(auditFile(folder), first);
  const person = scriptedPerson([]);
  sayLastUnlock(person.open(), { data: folder.path });
  return person.seen.slice(1);
}

it('names the last unlock and its factor, and counts what came since', () => {
  assert.deepEqual(says([opened(AT - 5, 'none'), { at: AT, type: 'sign-in-changed', what: 'password' }, opened(), { at: AT, type: 'session-closed', why: 'locked' }]), [`Last unlock   ${localTime(new Date(AT).toISOString())}, signed in with a passkey`, 'Since then    nothing to look at']);
  assert.match(says([opened(), { at: AT, type: 'sign-in-failed', reason: 'wrong-password' }])[1] ?? '', /^Since then +1 notice: twarrant notices --since \d{4}-\d\d-\d\d$/);
  assert.match(says([opened(), { at: AT, type: 'sign-in-failed', reason: 'wrong-password' }, { at: AT, type: 'sign-in-failed', reason: 'wrong-code' }])[1] ?? '', /^Since then +2 notices, 1 IMPORTANT: twarrant notices --since /);
});

it('counts a silent target only after its minute, and only of jobs that ended since', () => {
  const [before, later, now] = [AT - 1, AT + 1, Date.now()];
  assert.match(says([started('j', before), ended('j', before, false), opened()])[1] ?? '', /nothing/);
  assert.match(says([opened(), started('j', later), ended('j', now, false)])[1] ?? '', /nothing/);
  assert.match(says([opened(), started('j', later), ended('j', later, false)])[1] ?? '', /1 IMPORTANT/);
});

it('says when the log knows none or can\'t be read, and holds up nothing', () => {
  const none = ['Last unlock   none in this audit log'];
  assert.deepEqual([says(null), says([])], [none, none]);
  assert.deepEqual(says(null, 'something else '.repeat(200)), ['Last unlock   not known, the audit log can\'t be read: twarrant audit']);
});
