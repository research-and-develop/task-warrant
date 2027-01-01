/** As many servers as there can be, with the longest names, through everything that has to carry them. */
import assert from 'node:assert/strict';
import { it } from 'node:test';

import { systemClock } from '../../../src/cli/clock.ts';
import type { OperatorDesk } from '../../../src/core/operator/desk.ts';
import { MAX_SECRETS, MAX_SERVERS } from '../../../src/core/servers/server.ts';
import { shownEnds } from '../../../src/daemon/offer.ts';
import { pageOf } from '../../../src/daemon/operator.ts';
import { createEnvironment, EVERYTHING } from '../../../src/environment/index.ts';
import { askServers, Quota, serveOperator } from '../../../src/link/index.ts';
import { openVault, sealVault, Vault, type VaultContent, withSecret, withServer } from '../../../src/vault/index.ts';
import { trusted } from '../core/scripts/trusted.ts';
import { inMemory } from '../link/support.ts';
import { FakeRuntime, ManualRunner } from '../service/fakes.ts';

const good = (content: VaultContent | string): VaultContent => (typeof content === 'string' ? assert.fail(content) : content);
const login = { user: 'u'.repeat(32), address: `a.${'b'.repeat(251)}`, port: 65_535, identity: `ssh-rsa ${'A'.repeat(2_700)}`, is_old: true };

it('are kept, listed whole, and offered to an agent', async () => {
  const names = Array.from({ length: MAX_SERVERS }, (_, at) => `${'x'.repeat(59)}-${String(at).padStart(3, '0')}`);
  let content = names.reduce<VaultContent>((all, name) => good(withServer(all, name, login)), []);
  for (let at = 0; at < MAX_SECRETS; at++) content = good(withSecret(content, names, `${'S'.repeat(61)}_${String(at).padStart(2, '0')}`, 'geheim-geheim', '2027-06-30'));
  assert.deepEqual([withServer(content, 'one-more', null), withSecret(content, names, 'ONE_MORE', 'geheim-geheim', '2027-06-30')], ['too_many', 'too_many']);
  const sealed = sealVault({ servers: content, backup: null }, null) ?? assert.fail('too large');
  const vault = new Vault();
  const opened = openVault(sealed.bytes, sealed.mark);
  assert.ok(opened !== null && opened !== 'newer', 'it can not be read');
  vault.open(opened, null);

  const { ending, more_ending: more } = shownEnds(vault.servers, '2027-06-29');
  assert.deepEqual([ending.length + more, ending[0]?.servers.length, ending[0]?.more_servers], [MAX_SECRETS, 20, MAX_SERVERS - 20]);

  const quota = new Quota({ pace: { burst: 99, perSecond: 9 }, callsInProgress: 9 }, () => 0);
  const servers = (after: string | null) => pageOf(vault.servers, after);
  const { connect } = inMemory((bytes) => serveOperator(bytes, { quota, isWelcome: () => true }, { summary: assert.fail, lock: assert.fail, servers }, {} as OperatorDesk));
  const asked = await askServers(connect, systemClock);
  assert.deepEqual(asked, { ok: true, answer: { status: 'open', servers: vault.servers, copy: null } });

  const environment = createEnvironment({ name: 'main', scripts: () => [trusted('a'), trusted('b')], places: () => vault.places, runner: new ManualRunner(), runtime: new FakeRuntime(), journal: { record: () => 'kept' }, onClosed: () => {} });
  environment.operator.open('never', environment.warrantsFor(['claude'], 'never', EVERYTHING), 'code');
  const listed = environment.forClient('claude').scripts({});
  assert.deepEqual(listed.status === 'ok' && [listed.servers.length, ...listed.scripts.map(({ targets }) => targets)], [MAX_SERVERS, 'all', 'all']);
});
