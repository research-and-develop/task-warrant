import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { MAX_SECRETS, MAX_SERVERS, type ServerLogin } from '../../../src/core/servers/server.ts';
import { openVault, sealVault, Vault, type VaultBook, type VaultContent, withLogin, withoutSecret, withoutServer, withSecret, withServer } from '../../../src/vault/index.ts';

const LOGIN: ServerLogin = { user: 'deploy', address: '203.0.113.5', port: 22, identity: `ssh-ed25519 ${'A'.repeat(68)}`, is_old: false };
const good = (content: VaultContent | string): VaultContent => (typeof content === 'string' ? assert.fail(content) : content);
const book = (servers: VaultContent): VaultBook => ({ servers, backup: null });
const two = good(withServer(good(withServer([], 'web-01', LOGIN)), 'db-01', null));
const secrets = good(withSecret(two, ['web-01', 'db-01'], 'DB_PASSWORD', 'geheim-geheim', null));

describe('the vault as a file', () => {
  const { mark, bytes } = sealVault(book(secrets), null) ?? assert.fail('too large');

  it('comes back whole, and shows nothing of what is in it', () => {
    assert.deepEqual(openVault(bytes, mark), book(secrets));
    for (const text of ['web-01', 'deploy', '203.0.113.5', 'DB_PASSWORD', 'geheim', secrets[1]?.login?.key.private ?? '']) assert.equal(Buffer.from(bytes).includes(text), false, text);
  });

  it('keeps its key, and is never the same twice', () => {
    const again = sealVault(book(secrets), mark.key) ?? assert.fail('too large');
    assert.equal(again.mark.key, mark.key);
    assert.notEqual(again.mark.checksum, mark.checksum);
    assert.notEqual((sealVault(book(secrets), null) ?? assert.fail()).mark.key, mark.key);
  });

  it('doesn\'t open when anything is changed, cut or missing, with an older mark, or with another key', () => {
    for (let at = 0; at < bytes.length; at += 7) {
      const changed = Uint8Array.from(bytes);
      changed[at] = (changed[at] ?? 0) ^ 1;
      assert.equal(openVault(changed, mark), null, `byte ${at}`);
      assert.equal(openVault(bytes.subarray(0, at), mark), null, `cut at ${at}`);
    }
    const next = sealVault(book(two), mark.key) ?? assert.fail('too large');
    const other = sealVault(book(two), null) ?? assert.fail('too large');
    assert.deepEqual([openVault(null, mark), openVault(bytes, next.mark), openVault(bytes, { ...mark, key: other.mark.key }), openVault(bytes, { ...mark, key: 'AAAA' })], [null, null, null, null]);
  });

  it('is refused when it would be too large', () => {
    let content: VaultContent = [];
    for (let at = 0; at < 60; at++) content = good(withServer(content, `s-${at}`, null));
    const names = content.map(({ name }) => name);
    for (let at = 0; at < MAX_SECRETS; at++) content = good(withSecret(content, names, `S${at}`, 'x'.repeat(4_096), null));
    assert.equal(sealVault(book(content), null), null);
  });
});

describe('a change of the vault', () => {
  it('a server gets a key of its own, and none without a login', () => {
    const more = good(withServer(two, 'web-02', LOGIN));
    const keys = more.map(({ login }) => login?.key.private);
    assert.deepEqual([more.map(({ name }) => name), new Set(keys).size, keys[0]], [['db-01', 'web-01', 'web-02'], 3, undefined]);
    assert.deepEqual([withServer(two, 'web-01', null), two.length], ['exists', 2]);
  });

  it('another address keeps the key and the secrets', () => {
    const moved = good(withLogin(secrets, 'web-01', { ...LOGIN, address: 'new.example', is_old: true }));
    assert.deepEqual([moved[1]?.login?.to.address, moved[1]?.login?.key, moved[1]?.secrets, moved[0]], ['new.example', secrets[1]?.login?.key, secrets[1]?.secrets, secrets[0]]);
    assert.ok(good(withLogin(two, 'db-01', LOGIN))[0]?.login !== null);
    assert.equal(withLogin(two, 'web-09', LOGIN), 'unknown');
  });

  it('is for all the servers named, or for none', () => {
    assert.deepEqual([withSecret(two, ['web-01', 'web-09'], 'A', 'long-enough', null), withSecret(two, [], 'A', 'long-enough', null), withoutServer(two, 'web-09')], ['unknown', 'unknown', 'unknown']);
    assert.deepEqual(good(withoutSecret(secrets, ['web-01'], 'DB_PASSWORD')).map(({ secrets: left }) => Object.keys(left)), [['DB_PASSWORD'], []]);
    assert.equal(withoutSecret(good(withoutSecret(secrets, ['web-01'], 'DB_PASSWORD')), ['web-01', 'db-01'], 'DB_PASSWORD'), 'unknown');
    assert.deepEqual(good(withoutServer(secrets, 'web-01')).map(({ name }) => name), ['db-01']);
  });

  it('refuses a secret that can\'t be hidden, isn\'t one line, or has a name with a meaning of its own', () => {
    for (const value of ['', 'short-7', 'two\nlines', 'a\u0000bcdefgh', 'x'.repeat(4_097), 'bad\ud800xxxxx']) assert.equal(withSecret(two, ['web-01'], 'A', value, null), 'bad_secret', JSON.stringify(value));
    for (const name of ['PATH', 'lower', 'ARG_X', '', '__proto__']) assert.equal(withSecret(two, ['web-01'], name, 'long-enough', null), 'bad_secret', name);
    assert.ok(typeof withSecret(two, ['web-01'], 'A', '12345678 ä "\'$', null) !== 'string');
  });

  it('has room for so many and no more', () => {
    let content: VaultContent = [];
    for (let at = 0; at < MAX_SERVERS; at++) content = good(withServer(content, `s-${at}`, null));
    assert.equal(withServer(content, 'one-more', null), 'too_many');
    let full = two;
    for (let at = 0; at < MAX_SECRETS; at++) full = good(withSecret(full, ['db-01'], `S${at}`, 'long-enough', null));
    assert.deepEqual([withSecret(full, ['db-01'], 'MORE', 'long-enough', null), typeof withSecret(full, ['db-01'], 'S1', 'another-one', null)], ['too_many', 'object']);
  });
});

it('gives what a script needs while it is open, and nothing afterwards', () => {
  const vault = new Vault();
  assert.deepEqual([vault.isOpen, vault.places, vault.secretOf('web-01', 'DB_PASSWORD'), vault.loginTo('web-01')], [false, [], null, null]);
  vault.open(book(secrets), null);
  const login = vault.loginTo('web-01') ?? assert.fail('no login');
  assert.deepEqual([login.user, login.port, login.isOld, vault.secretOf('web-01', 'DB_PASSWORD')], ['deploy', 22, false, 'geheim-geheim']);
  assert.deepEqual([vault.loginTo('db-01'), vault.secretOf('db-01', 'constructor'), vault.secretOf('web-09', 'DB_PASSWORD')], [null, null, null]);
  assert.deepEqual(vault.servers, [{ name: 'db-01', login: null, secrets: ['DB_PASSWORD'], ends: { DB_PASSWORD: null } }, { name: 'web-01', login: LOGIN, secrets: ['DB_PASSWORD'], ends: { DB_PASSWORD: null } }]);
  assert.equal(JSON.stringify(vault.servers).includes('geheim'), false);
  vault.close();
  assert.deepEqual([vault.isOpen, vault.servers, vault.secretOf('web-01', 'DB_PASSWORD'), vault.loginTo('web-01')], [false, [], null, null]);
});
