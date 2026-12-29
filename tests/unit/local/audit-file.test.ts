/** Where the log lies, with real files. */
import assert from 'node:assert/strict';
import { existsSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { it } from 'node:test';

import { auditFile, findAuditFile, LocalProblem } from '../../../src/local/index.ts';
import { ON_WINDOWS, temporaryFolder } from './support.ts';

it('looking for it makes nothing; making it gives an empty file for this account only, once', () => {
  const folder = temporaryFolder();
  assert.equal(findAuditFile(folder), null);
  assert.equal(existsSync(path.join(folder.path, 'audit')), false);
  const file = auditFile(folder);
  assert.deepEqual([findAuditFile(folder), statSync(file).size], [file, 0]);
  if (!ON_WINDOWS) assert.deepEqual([file, path.dirname(file)].map((each) => statSync(each).mode & 0o777), [0o600, 0o700]);
  writeFileSync(file, 'kept');
  assert.equal(statSync(auditFile(folder)).size, 4);
});

it('a side file without its log is never written over: it can hold the newest entries', () => {
  const folder = temporaryFolder();
  const file = auditFile(folder);
  writeFileSync(`${file}-wal`, 'entries');
  assert.equal(auditFile(folder), file, 'together they are fine');
  unlinkSync(file);
  assert.throws(() => auditFile(folder), (error) => error instanceof LocalProblem && /log\.db-wal is still there/.test(error.message));
  assert.throws(() => findAuditFile(folder), LocalProblem, 'and is not called an empty log');
  assert.equal(existsSync(file), false);
});

it('says so when it can not be made', () => {
  const folder = temporaryFolder();
  writeFileSync(path.join(folder.path, 'audit'), 'a file');
  assert.throws(() => auditFile(folder), LocalProblem);
});
