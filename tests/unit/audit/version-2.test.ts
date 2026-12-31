/** Version 3 of the log is version 2 with words about passkeys, and begins with the first of them. */
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { it } from 'node:test';

import { openAuditLog, readAudit } from '../../../src/audit/index.ts';
import { setUp } from './support.ts';

const ALL = { unconfirmed: false, last: 99 };
const LATER = Date.UTC(2026, 11, 29, 9);

it('stays at version 2 until there is something about a passkey, and keeps all that was in it', (t) => {
  const { file, open } = setUp(t);
  const version = () => { const database = new DatabaseSync(file, { readOnly: true }); const row = database.prepare('PRAGMA user_version').get(); database.close(); return row?.['user_version']; };
  const log = open();
  log.record({ at: LATER, type: 'sign-in-failed', reason: 'wrong-code' });
  log.close();
  assert.equal(version(), 2, 'whoever has no passkey can go back');
  const failed = () => readAudit(file, ALL).filter((line) => line.kind === 'event' && line.event === 'sign_in_failed');
  assert.equal(failed().length, 1);
  const next = openAuditLog(file, LATER + 1);
  next.record({ at: LATER + 2, type: 'sign-in-failed', reason: 'wrong-passkey' });
  for (const what of ['passkey-added', 'passkey-removed', 'app-removed'] as const) next.record({ at: LATER + 3, type: 'sign-in-changed', what });
  next.record({ at: LATER + 4, type: 'session-opened', end: 'never', warrants: ['a'], agents: ['a'], factor: 'passkey' });
  next.close();
  assert.equal(version(), 3);
  openAuditLog(file, LATER + 5).close();
  const words = readAudit(file, ALL).flatMap((line) => (line.kind !== 'event' ? [] : line.event === 'sign_in_failed' ? [line.reason] : line.event === 'sign_in_changed' ? [line.what] : line.event === 'session_opened' ? [line.factor] : []));
  assert.deepEqual(words, ['wrong_code', 'wrong_passkey', 'passkey_added', 'passkey_removed', 'app_removed', 'passkey']);
});

it('gets version 4 with the first script that is trusted, and never goes back', (t) => {
  const { file, open } = setUp(t);
  const version = () => { const database = new DatabaseSync(file, { readOnly: true }); const row = database.prepare('PRAGMA user_version').get(); database.close(); return row?.['user_version']; };
  const log = open();
  const scripts = [{ name: 'disk-report', checksum: 'a'.repeat(64) }];
  for (const what of ['trusted', 'untrusted', 'not-saved'] as const) log.record({ at: LATER, type: 'scripts-changed', what, scripts });
  log.record({ at: LATER, type: 'sign-in-changed', what: 'passkey-added' });
  log.close();
  const next = openAuditLog(file, LATER + 1);
  next.record({ at: LATER + 2, type: 'sign-in-failed', reason: 'wrong-passkey' });
  next.close();
  assert.equal(version(), 4);
  assert.deepEqual(readAudit(file, ALL).flatMap((line) => (line.kind === 'event' && line.event === 'scripts_changed' ? [[line.what, line.scripts]] : [])), [['trusted', scripts], ['untrusted', scripts], ['not_saved', scripts]]);
});
