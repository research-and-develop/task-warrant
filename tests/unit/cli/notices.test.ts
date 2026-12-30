/** `twarrant notices`, with real files. What is a notice is tested in tests/unit/notices. */
import assert from 'node:assert/strict';
import { renameSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { it, type TestContext } from 'node:test';

import { openAuditLog } from '../../../src/audit/index.ts';
import { main } from '../../../src/cli/main.ts';
import { jsonLine } from '../../../src/cli/json-line.ts';
import { noticeText } from '../../../src/cli/notice-text.ts';
import { localTime } from '../../../src/cli/time-text.ts';
import { auditFile } from '../../../src/local/index.ts';
import type { Notice } from '../../../src/notices/index.ts';
import { temporaryFolder } from '../local/support.ts';
import { bufferIo, printing } from './buffer-io.ts';

const NOW = Date.now() - 5_000;

function setUp(t: TestContext) {
  const folder = temporaryFolder();
  const open = () => {
    const log = openAuditLog(auditFile(folder), NOW);
    const state = { isOpen: true };
    const close = () => {
      if (state.isOpen) log.close();
      state.isOpen = false;
    };
    t.after(close);
    return { record: log.record.bind(log), close };
  };
  /** `at` runs before a line is taken, as a window would hang there. */
  const run = async (args: readonly string[], at: (line: string, io: ReturnType<typeof bufferIo>) => void = () => {}) => {
    const io = bufferIo();
    const exitCode = await main(['notices', ...args, '--data', folder.path], printing({ ...io, out: (line) => { at(line, io); io.out(line); } }));
    return { exitCode, out: io.stdout, err: io.stderr, rings: io.state.rings };
  };
  return { folder, open, run };
}

it('a wrong command line: exit code 2', async (t) => {
  const { run } = setUp(t);
  for (const args of [['x'], ['--last', '0'], ['--last', '1001'], ['--since', 'yesterday'], ['--follow', '--follow']]) {
    const { exitCode, out, err } = await run(args);
    assert.deepEqual([exitCode, out, err.length], [2, [], 1], args.join(' '));
  }
});

it('a list of the last week, for a person and for a program', async (t) => {
  const { open, run } = setUp(t);
  assert.deepEqual(await run([]), { exitCode: 0, out: ['nothing to tell'], err: [], rings: 0 });
  assert.deepEqual((await run(['--json'])).out, []);
  const log = open();
  log.record({ at: NOW - 8 * 86_400_000, type: 'session-closed', why: 'ended' });
  log.record({ at: NOW, type: 'session-closed', why: 'locked' });
  log.record({ at: NOW, type: 'sign-in-failed', reason: 'wrong-code' });
  const { exitCode, out, rings } = await run([]);
  assert.deepEqual([exitCode, out.length, rings], [0, 2, 0]);
  assert.match(out[0] ?? '', /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d    locked$/);
  assert.match(out[1] ?? '', / !  wrong code WITH THE RIGHT PASSWORD\. If that was not you: twarrant password$/);
  assert.deepEqual((await run(['--json', '--last', '1'])).out.map((line) => JSON.parse(line) as unknown), [{ at: new Date(NOW).toISOString(), important: true, kind: 'sign_in_failed', reason: 'wrong_code', count: 1, first: new Date(NOW).toISOString() }]);
  assert.equal((await run(['--since', '2020-01-01'])).out.length, 3);
});

it('a log that can\'t be read is a failure, also with --follow', async (t) => {
  const { folder, run } = setUp(t);
  writeFileSync(auditFile(folder), 'something else '.repeat(200));
  for (const args of [[], ['--follow']]) {
    const { exitCode, out, err } = await run(args);
    assert.deepEqual([exitCode, out], [1, []]);
    assert.match(err.join(), /^twarrant notices: the log is damaged/);
  }
});

it('--follow tells what comes, rings at most once a minute, and a window that hangs holds up nobody', async (t) => {
  const { folder, open, run } = setUp(t);
  const log = open();
  const { exitCode, out, rings } = await run(['--follow'], (line, io) => {
    if (line.startsWith('Waiting')) {
      for (const what of ['password', 'passkey-added'] as const) log.record({ at: Date.now(), type: 'sign-in-changed', what });
      return;
    }
    if (line.includes('passkey added')) io.state.isUnread = true;
    if (!line.includes('password changed')) return;
    // The window hangs in this very line. Whoever read the log has let go of it.
    log.record({ at: Date.now(), type: 'session-closed', why: 'locked' });
    const other = new DatabaseSync(auditFile(folder));
    assert.equal(other.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get()?.['busy'], 0);
    other.close();
  });
  assert.deepEqual([exitCode, rings], [0, 1]);
  assert.deepEqual(out.map((line) => line.replace(/^[\d-]{10} [\d:]{8} /, '')), ['nothing to tell', 'Waiting for new ones. Ctrl+C stops it.', '!  password changed. If that was not you: twarrant lock. Then stop twarrantd, delete its file "sign-in" and set up anew', '!  passkey added. If that was not you: twarrant lock. Then stop twarrantd, delete its file "sign-in" and set up anew']);
});

it('--follow doesn\'t ring for the usual', async (t) => {
  const { open, run } = setUp(t);
  const log = open();
  const { out, rings } = await run(['--follow'], (line, io) => {
    if (line.startsWith('Waiting')) log.record({ at: Date.now(), type: 'session-closed', why: 'locked' });
    if (line.endsWith('locked')) io.state.isUnread = true;
  });
  assert.deepEqual([out.length, rings], [3, 0]);
});

it('--follow --json rings no bell, and a folder in disorder is told and not the end', async (t) => {
  const { folder, open, run } = setUp(t);
  const first = open();
  first.record({ at: NOW, type: 'session-closed', why: 'locked' });
  first.close();
  const file = auditFile(folder);
  const { exitCode, out, rings } = await run(['--follow', '--json'], (_, io) => {
    if (io.stdout.length === 0) {
      renameSync(file, `${file}.old`);
      // Without its main file this is refused everywhere else.
      writeFileSync(`${file}-wal`, 'x');
    } else io.state.isUnread = true;
  });
  assert.deepEqual([exitCode, rings, out.map((line) => (JSON.parse(line) as Notice).kind)], [0, 0, ['session_closed', 'log_unreadable']]);
});

it('JSON stays JSON, whatever a changed log holds', () => {
  const value = { client: 'a\u{7f}\u{202e}\u{1f600}é"' };
  assert.match(jsonLine(value), /^[ -~]+$/);
  assert.deepEqual(JSON.parse(jsonLine(value)), value);
});

it('every kind has its own words, and none has an address', () => {
  const [at, first] = ['2026-12-30T10:00:01.000Z', '2026-12-30T09:12:00.000Z'];
  const sum = { count: 14, first };
  const cases: readonly (readonly [Notice, RegExp])[] = [
    [{ at, important: false, kind: 'session_opened', until: first, agents: ['a', 'b'], factor: 'passkey' }, new RegExp(`opened for a, b until ${localTime(first)}, signed in with a passkey$`)],
    [{ at, important: false, kind: 'session_opened', until: 'never', agents: null, factor: null }, /opened for agents WITHOUT AN END$/],
    [{ at, important: false, kind: 'session_closed', why: 'ended' }, /the session ended, agents wait$/],
    [{ at, important: true, kind: 'sign_in_changed', what: 'something_new' }, /sign-in changed: something new\./],
    [{ at, important: false, kind: 'sign_in_failed', reason: 'wrong_password', ...sum }, new RegExp(`wrong password 14 times since ${localTime(first)}$`)],
    [{ at, important: true, kind: 'service_killed' }, /was killed/],
    [{ at, important: true, kind: 'entries_lost', ...sum }, /14 of what happened could not be recorded/],
    [{ at, important: true, kind: 'log_full', client: 'a', ...sum }, /a gets no more jobs/],
    [{ at, important: false, kind: 'refused', client: 'a', reasons: ['target_not_covered', 'busy'], ...sum }, /a was refused 14 times since .*: target not covered, busy$/],
    [{ at, important: false, kind: 'refused', client: 'a', reasons: ['busy'], count: 1, first }, /a was refused: busy$/],
    [{ at, important: false, kind: 'refused_by_many', clients: 7, ...sum }, /7 more agents were refused 14 times/],
    [{ at, important: true, kind: 'unconfirmed', client: 'a', count: 1, first }, /1 job of a ended, but the target did NOT confirm/],
    [{ at, important: true, kind: 'log_missing' }, /is gone$/],
    [{ at, important: true, kind: 'log_unreadable' }, /can't be read/],
    [{ at, important: true, kind: 'log_replaced' }, /another audit log/],
  ];
  for (const [notice, expected] of cases) {
    const text = noticeText(notice);
    assert.match(text, expected);
    assert.equal(text.slice(19, 23), notice.important ? ' !  ' : '    ', 'its own column');
    assert.doesNotMatch(text, /https?:/);
  }
});
