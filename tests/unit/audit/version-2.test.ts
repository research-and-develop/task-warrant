/** Logs of versions 2 to 4: the same tables, and later ones have words that the earlier ones don't know. */
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { it } from 'node:test';

import { openAuditLog, readAudit } from '../../../src/audit/index.ts';
import { ended, setUp, START, started } from './support.ts';

const ALL = { unconfirmed: false, last: 99 };
const LATER = START + 60_000;

it('are read as they are, and a service brings them to its own version with all that is in them', (t) => {
  for (const version of [2, 3, 4]) {
    const { file, open, tamper } = setUp(t);
    const log = open();
    log.record(started('j-1'));
    log.record(ended('j-1'));
    log.record({ at: START, type: 'sign-in-failed', reason: 'wrong-code' });
    log.close();
    tamper(`ALTER TABLE jobs DROP COLUMN checksum; ALTER TABLE jobs DROP COLUMN exit_code; PRAGMA user_version = ${version}`);
    const before = readAudit(file, ALL);
    assert.deepEqual(before.map((line) => (line.kind === 'job' ? [line.script, line.checksum, line.exit_code] : line.kind)), ['event', ['disk-report', null, null], 'event']);

    const next = openAuditLog(file, LATER);
    next.record(started('j-2', LATER));
    next.record({ ...ended('j-2', LATER + 1), exitCode: 3 } as ReturnType<typeof ended>);
    next.close();
    const lines = readAudit(file, ALL);
    assert.deepEqual(lines.slice(0, before.length), before);
    const job = lines.at(-1);
    assert.deepEqual(job?.kind === 'job' && [job.checksum, job.exit_code], ['a'.repeat(64), 3]);
    const database = new DatabaseSync(file, { readOnly: true });
    assert.equal(database.prepare('PRAGMA user_version').get()?.['user_version'], 6);
    database.close();
  }
});

it('words about passkeys and scripts are kept', (t) => {
  const { file, open } = setUp(t);
  const log = open();
  const scripts = [{ name: 'disk-report', checksum: 'a'.repeat(64) }];
  for (const what of ['trusted', 'untrusted', 'not-saved'] as const) log.record({ at: LATER, type: 'scripts-changed', what, scripts });
  for (const what of ['passkey-added', 'passkey-removed', 'app-removed'] as const) log.record({ at: LATER, type: 'sign-in-changed', what });
  log.record({ at: LATER, type: 'sign-in-failed', reason: 'wrong-passkey' });
  log.record({ at: LATER, type: 'session-opened', end: 'never', warrants: ['a'], agents: ['a'], factor: 'passkey' });
  log.close();
  const words = readAudit(file, ALL).flatMap((line) => (line.kind !== 'event' ? [] : line.event === 'sign_in_failed' ? [line.reason] : line.event === 'sign_in_changed' || line.event === 'scripts_changed' ? [line.what] : line.event === 'session_opened' ? [line.factor] : []));
  assert.deepEqual(words, ['trusted', 'untrusted', 'not_saved', 'passkey_added', 'passkey_removed', 'app_removed', 'wrong_passkey', 'passkey']);
});
