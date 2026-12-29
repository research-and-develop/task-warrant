/** `twarrantd` and its log, in this process, over a real pipe. */
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { it } from 'node:test';

import { readAudit } from '../../../src/audit/index.ts';
import { createDemo } from '../../../src/demo/index.ts';
import { addressOf } from '../../../src/local/address.ts';
import type { DataFolder } from '../../../src/local/index.ts';
import { ON_WINDOWS } from '../local/support.ts';
import { agentOf, disk, setUp, start, twarrant } from './support.ts';

const fileOf = (folder: DataFolder) => path.join(folder.path, 'audit', 'log.db');
const jobsIn = (folder: DataFolder) => readAudit(fileOf(folder), { unconfirmed: false, last: 99 }).filter(({ kind }) => kind === 'job').length;

it('while nothing can be written no job starts, a lock works at once, and the gap is in the log after', async (t) => {
  const folder = setUp('a');
  const { process, exitCode } = await start(t, folder);
  const agent = agentOf(t, folder, 'a');
  const plan = await agent.plan(disk('web-01'));
  const input = { plan_id: plan.status === 'planned' ? plan.plan_id : '' };
  const other = new DatabaseSync(fileOf(folder));
  other.exec('BEGIN IMMEDIATE');
  assert.deepEqual(await agent.run(input), { status: 'unavailable', reason: 'not_recorded' });
  assert.equal(jobsIn(folder), 0);
  assert.match((await twarrant(folder, 'status')).out.join('\n'), /unrecorded +1 /);
  assert.deepEqual(await twarrant(folder, 'lock'), { exitCode: 0, out: ['locked'], err: [] });
  assert.equal((await agent.run(input)).status, 'locked');
  other.close();
  process.stop();
  assert.equal(await exitCode, 0);
  const events = readAudit(fileOf(folder), { unconfirmed: false, last: 99 }).map((line) => (line.kind === 'event' ? line.event : line.kind));
  assert.deepEqual(events, ['service_started', 'session_opened', 'service_stopped', 'entries_lost']);
});

it('the log is at rest when the service has stopped: one file, which can be moved', async (t) => {
  const folder = setUp();
  const { process, exitCode } = await start(t, folder);
  process.stop();
  await exitCode;
  assert.deepEqual(['', '-wal', '-shm'].map((end) => existsSync(`${fileOf(folder)}${end}`)), [true, false, false]);
});

it('a start that fails after the log was opened does not look like a kill', async (t) => {
  const folder = setUp();
  const { exitCode } = await start(t, folder, (...parts) => {
    // What it needs next is gone now, so nobody can come in.
    if (ON_WINDOWS) {
      const taken = createServer().listen(addressOf(folder));
      t.after(() => taken.close());
    } else {
      mkdirSync(path.join(folder.path, 'service.sock', 'in-the-way'), { recursive: true });
    }
    return createDemo(...parts);
  });
  assert.equal(await exitCode, 1);
  const events = readAudit(fileOf(folder), { unconfirmed: false, last: 99 }).map((line) => (line.kind === 'event' ? line.event : line.kind));
  assert.deepEqual(events, ['service_started', 'session_opened', 'session_closed', 'service_stopped']);
});

it('does not start when only the side file of a log is left', async (t) => {
  const folder = setUp();
  const first = await start(t, folder);
  first.process.stop();
  await first.exitCode;
  rmSync(fileOf(folder));
  writeFileSync(`${fileOf(folder)}-wal`, 'entries');
  const { io, exitCode } = await start(t, folder);
  assert.equal(await exitCode, 1);
  assert.deepEqual(io.stdout, []);
  assert.match(io.stderr.join(), /^twarrantd: .*log\.db-wal is still there/);
});
