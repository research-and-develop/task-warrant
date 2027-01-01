/** What somebody pastes on a server. `npm run library` runs the block for a new user on each system, twice: only root can. */
import assert from 'node:assert/strict';
import { it } from 'node:test';

import { forUser, newUserBlock } from '../../../src/cli/server-login.ts';
import { place, scriptOf } from '../runner/support.ts';

const LINE = 'ecdsa-sha2-nistp384 AAAA+/== taskwarrant';

it('the line comes in once, on a row of its own, also after a last row without an end', async () => {
  const body = `mkdir -p ~/.ssh\nprintf 'ssh-ed25519 BBBB mine' > ~/.ssh/authorized_keys\n${forUser(LINE)}\n${forUser(LINE)}\ncat ~/.ssh/authorized_keys`;
  const ran = await place().run(scriptOf(body));
  assert.ok(ran.ended === 'by_itself' && ran.exitCode === 0, JSON.stringify(ran));
  assert.equal(ran.output, `ssh-ed25519 BBBB mine\n${LINE}\n`);
  const fresh = await place().run(scriptOf(`${forUser(LINE)}\ncat ~/.ssh/authorized_keys`));
  assert.ok(fresh.ended === 'by_itself' && fresh.output === `\n${LINE}\n`, JSON.stringify(fresh));
});

it('the block for a new user is right for a shell, and sudo reads its rule only once it was checked', async () => {
  const block = newUserBlock(LINE, 'task.warrant');
  assert.deepEqual([block[0], block.at(-1)], ['$(command -v sudo || command -v doas) sh -eu <<\'END\'', 'END']);
  const ran = await place().run(scriptOf(`sh -n <<'OUTER'\n${block.slice(1, -1).join('\n')}\nOUTER`));
  assert.ok(ran.ended === 'by_itself' && ran.exitCode === 0 && ran.errors === '', JSON.stringify(ran));
  const at = (part: string) => block.findIndex((row) => row.includes(part));
  assert.ok(block.includes("rule='/etc/sudoers.d/taskwarrant-task_warrant'"), 'sudo skips a file with a "." in its name');
  assert.ok(at('> "$rule.new"') < at('visudo -cqf') && at('visudo -cqf') < at('mv "$rule.new"'));
});
