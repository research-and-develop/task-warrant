/** A desk for servers and their backup, in simulated time, without a pipe, a folder or a server. */
import assert from 'node:assert/strict';

import type { AskedBackup } from '../../../src/core/backup/asked.ts';
import type { JournalEntry } from '../../../src/core/journal/events.ts';
import type { PagePurpose } from '../../../src/core/operator/desk.ts';
import type { AskedServer } from '../../../src/core/servers/asked.ts';
import type { Login } from '../../../src/core/servers/login.ts';
import type { ServerLogin } from '../../../src/core/servers/server.ts';
import { Desk } from '../../../src/daemon/desk.ts';
import type { Tried } from '../../../src/daemon/login-check.ts';
import { VaultKeeper } from '../../../src/daemon/vault-keeper.ts';
import { createEnvironment } from '../../../src/environment/index.ts';
import { Vault } from '../../../src/vault/index.ts';
import { trusted } from '../core/scripts/trusted.ts';
import { Shelf } from '../scripts/shelf.ts';
import { ManualRunner } from '../service/fakes.ts';
import { finished, PASSWORD, ready } from '../sign-in/support.ts';

export const LOGIN: ServerLogin = { user: 'deploy', address: '203.0.113.5', port: 22, identity: `ssh-ed25519 ${'A'.repeat(68)}`, is_old: false };
export const SECRET = 'geheim-geheim';
export const add = (name: string, login: ServerLogin | null = LOGIN, anew = false): AskedServer => ({ do: 'add', name, login, anew });
export const secret = (value: string | null, ...servers: string[]): AskedServer => ({ do: 'secret', name: 'DB_PASSWORD', value, ends: null, servers });

export async function setUp() {
  const all = await ready();
  const [entries, vaultStore, outbox, inbox, journal, vault, runner] = [[] as JournalEntry[], new Shelf(), new Shelf(), new Shelf(), { works: true }, new Vault(), new ManualRunner()];
  const record = (entry: JournalEntry) => {
    if (!journal.works) throw new Error('full');
    entries.push(entry);
    return 'kept' as const;
  };
  const scripts = [trusted('backup', { secrets: ['DB_PASSWORD'], login: 'ssh' }), trusted('disk-report')];
  const environment = createEnvironment({ name: 'main', scripts: () => scripts, places: () => vault.places, runner, runtime: all.runtime, journal: { record }, onClosed: () => { vault.close(); } });
  const tried: { readonly target: string; readonly login: Login; readonly signal: AbortSignal }[] = [];
  const answers: { next: (login: Login) => Tried } = { next: () => ({ result: 'ready', said: '' }) };
  const tryLogin = async (target: string, login: Login, signal: AbortSignal) => { tried.push({ target, login, signal }); return answers.next(login); };
  const keeper = new VaultKeeper({ signIn: all.signIn, store: vaultStore, outbox, vault, computer: 'my-pc', now: () => all.runtime.time, record: (event) => environment.operator.record(event) });
  const desk = () => new Desk({ signIn: all.signIn, environment, page: null, scripts: new Shelf(), keeper, inbox, vault, tryLogin, keys: () => ['claude'], after: (ms, run) => all.runtime.after(ms, run) });
  const signsIn = async (purpose: Exclude<PagePurpose, 'passkey'> = 'servers', at = desk()) => {
    assert.equal((await finished(at.sign_in({ purpose, password: PASSWORD, code: await all.phone.nextCode() }), all.runtime)).status, 'signed_in');
    return at;
  };
  const does = async (asked: AskedServer) => (await signsIn()).server(asked);
  const asks = async (asked: AskedBackup) => (await signsIn()).backup(asked);
  const unlocks = async () => {
    const at = await signsIn('unlock');
    const offer = await at.offer({ who: 'all', minutes: null, only: null, read_only: false, on: null });
    return [offer, await at.open()] as const;
  };
  const told = () => entries.flatMap((entry) => (entry.type === 'servers-changed' ? [`${entry.what} ${entry.servers.join(' ')} ${entry.secret ?? ''}`.trim()] : []));
  const looks = async (name: string) => does({ do: 'look', name });
  return { ...all, entries, vaultStore, outbox, inbox, keeper, journal, vault, runner, environment, tried, answers, desk, signsIn, does, asks, unlocks, told, looks };
}
