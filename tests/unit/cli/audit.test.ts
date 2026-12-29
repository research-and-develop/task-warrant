/** `twarrant audit`: what it accepts, and what it says when there is nothing to show. With real files. */
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { it } from 'node:test';

import { openAuditLog } from '../../../src/audit/index.ts';
import { main } from '../../../src/cli/main.ts';
import { auditFile } from '../../../src/local/index.ts';
import { temporaryFolder } from '../local/support.ts';
import { bufferIo, printing } from './buffer-io.ts';

const START = Date.UTC(2026, 11, 29, 9);

async function audit(folder: string, ...args: string[]) {
  const io = bufferIo();
  const exitCode = await main(['audit', ...args, '--data', folder], printing(io));
  return { exitCode, out: io.stdout, err: io.stderr };
}

it('a wrong command line: exit code 2, and nothing is read', async () => {
  const folder = temporaryFolder();
  writeFileSync(auditFile(folder), 'not a log, and reading it would be exit code 1');
  const wrong = [['a', 'b'], ['a', '--unconfirmed'], ['a', '--last', '3'], ['--last', '0'], ['--last', '1001'], ['--last', '-1'], ['--last', '5x'], ['--since', '2026-13-01'], ['--before', '2026-12-29T09:00'], ['--client', '']];
  for (const args of wrong) {
    const { exitCode, out, err } = await audit(folder.path, ...args);
    assert.deepEqual([exitCode, out, err.length], [2, [], 1], args.join(' '));
  }
});

it('says when there is nothing, when there is no such job, and when the log is damaged', async () => {
  const folder = temporaryFolder();
  assert.deepEqual(await audit(folder.path), { exitCode: 0, out: ['nothing recorded'], err: [] });
  assert.deepEqual(await audit(folder.path, '--json'), { exitCode: 0, out: [], err: [] });
  const file = auditFile(folder);
  const log = openAuditLog(file, START);
  log.record({ at: START, type: 'session-closed', why: 'locked' });
  log.close();
  assert.deepEqual((await audit(folder.path)).out, ['2026-12-29T09:00:00.000Z  service started', '2026-12-29T09:00:00.000Z  session locked']);
  assert.deepEqual((await audit(folder.path, '--since', '2026-12-30')).out, ['nothing recorded']);
  assert.equal((await audit(folder.path, '--before', '2026-12-29T09:00:00.001Z', '--last', '1')).out.length, 1);
  const unknown = await audit(folder.path, 'p-1');
  assert.deepEqual([unknown.exitCode, unknown.out], [1, []]);
  assert.match(unknown.err.join(), /so far/);
  writeFileSync(file, 'something else '.repeat(200));
  const damaged = await audit(folder.path);
  assert.deepEqual([damaged.exitCode, damaged.out], [1, []]);
  assert.match(damaged.err.join(), /^twarrant audit: the log is damaged/);
});
