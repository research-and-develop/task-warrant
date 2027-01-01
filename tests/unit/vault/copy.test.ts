import assert from 'node:assert/strict';
import { createCipheriv } from 'node:crypto';
import { describe, it } from 'node:test';

import { fileNameOf, headOf } from '../../../src/core/backup/head.ts';
import type { ServerLogin } from '../../../src/core/servers/server.ts';
import { differencesOf, newRecoveryKey, openCopy, openVault, readRecoveryKey, recoveryText, sealCopy, sealVault, type VaultContent, withEnds, withLogin, withoutSecret, withSecret, withServer } from '../../../src/vault/index.ts';

const LOGIN: ServerLogin = { user: 'deploy', address: '203.0.113.5', port: 22, identity: `ssh-ed25519 ${'A'.repeat(68)}`, is_old: false };
const good = (content: VaultContent | string): VaultContent => (typeof content === 'string' ? assert.fail(content) : content);
const two = good(withServer(good(withServer([], 'web-01', LOGIN)), 'db-01', null));
const servers = good(withSecret(two, ['web-01', 'db-01'], 'DB_PASSWORD', 'geheim-geheim', '2027-06-30'));
const key = newRecoveryKey();
const setting = { key: Buffer.from(key).toString('base64'), folder: '/media/stick', id: '3f9a1c20', number: 12 };
const READY = `${'0123456789abcdef'}${'f'.repeat(48)}`;
const MADE = '2027-01-02T18:44:10.000Z';

describe('the file of a backup', () => {
  const bytes = sealCopy(servers, setting, READY, MADE, 'my-pc');

  it('comes back whole with its key, and shows only when, where and for which key it was made', () => {
    const head = { taskwarrant_backup: 1, vault: '3f9a1c20', number: 12, state: '0123456789abcdef', made: MADE, computer: 'my-pc', key: headOf(bytes)?.key ?? '' } as const;
    assert.deepEqual(openCopy(bytes, key), { head, servers });
    assert.deepEqual([headOf(bytes), fileNameOf(head)], [head, 'taskwarrant-3f9a1c20-000012-2027-01-02.backup']);
    for (const text of ['web-01', 'deploy', '203.0.113.5', 'DB_PASSWORD', 'geheim', '/media/stick', setting.key, recoveryText(key).slice(0, 4), servers[1]?.login?.key.private ?? '']) assert.equal(Buffer.from(bytes).includes(text), false, text);
  });

  it('opens with nothing changed, cut, added or exchanged', () => {
    for (let at = 0; at < bytes.length; at++) {
      const changed = Uint8Array.from(bytes);
      changed[at] = (changed[at] ?? 0) ^ 1;
      assert.equal(typeof openCopy(changed, key), 'string', `byte ${at}`);
      if (at % 5 === 0) assert.equal(typeof openCopy(bytes.subarray(0, at), key), 'string', `cut at ${at}`);
    }
    assert.equal(openCopy(Buffer.concat([bytes, Buffer.from('x')]), key), 'damaged');
    const other = sealCopy(servers, { ...setting, number: 99 }, READY, MADE, 'my-pc');
    const line = (all: Uint8Array) => Buffer.from(all).indexOf('\n') + 1;
    assert.equal(openCopy(Buffer.concat([other.subarray(0, line(other)), bytes.subarray(line(bytes))]), key), 'damaged', 'an old one under the line of a newer one');
  });

  it('says whether the key, the file or the version is the trouble', () => {
    const first = (value: object) => Buffer.from(`${JSON.stringify(value)}\nrest`);
    assert.deepEqual([openCopy(bytes, newRecoveryKey()), openCopy(Buffer.from('hello\n'), key), openCopy(new Uint8Array(), key), openCopy(first({ taskwarrant_backup: 2, more: [] }), key), openCopy(first({ taskwarrant_backup: 1 }), key)], ['other_key', 'no_backup', 'no_backup', 'newer', 'damaged']);
  });
});

it('a later content inside is newer, and not damaged', () => {
  const own = Buffer.from(setting.key, 'base64');
  const line = Buffer.from(`${JSON.stringify({ ...headOf(sealCopy(servers, setting, READY, MADE, 'my-pc')) })}\n`);
  const nonce = Buffer.alloc(12, 7);
  const cipher = createCipheriv('aes-256-gcm', own, nonce).setAAD(line);
  assert.equal(openCopy(Buffer.concat([line, nonce, cipher.update(JSON.stringify({ version: 3, more: true })), cipher.final(), cipher.getAuthTag()]), key), 'newer');
});

it('says how many would lose a secret of those that are not named', () => {
  const many = Array.from({ length: 60 }, (_, at) => ({ name: `web-${at}`, login: null, secrets: { DB: { value: 'geheim-geheim', ends: null } } }));
  const { changes, more_changes: more, more_losing: losing } = differencesOf(many, many.map((server, at) => ({ ...server, secrets: at < 55 ? {} : { DB: { value: 'another-value', ends: null } } })));
  assert.deepEqual([changes.length, more, losing], [50, 10, 5]);
});

describe('the recovery key', () => {
  it('is text that survives being copied and typed', () => {
    const text = recoveryText(key);
    assert.match(text, /^(?:[A-Z2-7]{4}-){13}[A-Z2-7]{4}$/);
    for (const typed of [text, text.toLowerCase(), text.replaceAll('-', ''), ` ${text.replaceAll('-', ' ')}\n`]) assert.deepEqual(Buffer.from(readRecoveryKey(typed) ?? []), Buffer.from(key));
  });

  it('a mistake is found: one letter, two that changed places, or a part that is missing', () => {
    const text = recoveryText(key).replaceAll('-', '');
    let missed = 0;
    for (let at = 0; at < text.length; at++) {
      for (const letter of 'AZ27') if (text[at] !== letter && readRecoveryKey(text.slice(0, at) + letter + text.slice(at + 1)) !== null) missed += 1;
      const swapped = text.slice(0, at) + (text[at + 1] ?? '') + (text[at] ?? '') + text.slice(at + 2);
      if (swapped !== text && readRecoveryKey(swapped) !== null) missed += 1;
    }
    // Four letters find all but one in a million.
    assert.equal(missed, 0);
    for (const wrong of ['', text.slice(1), `${text}A`, '0'.repeat(56), 'ä'.repeat(56)]) assert.equal(readRecoveryKey(wrong), null);
  });
});

describe('the second version of the vault', () => {
  const kept = (book: Parameters<typeof sealVault>[0]) => { const sealed = sealVault(book, null) ?? assert.fail(); return openVault(sealed.bytes, sealed.mark); };
  it('keeps ends and the backup, and what has neither stays as an older TaskWarrant knows it', () => {
    for (const book of [{ servers, backup: setting }, { servers: two, backup: setting }, { servers, backup: null }, { servers: good(withSecret(two, ['db-01'], 'A', 'geheim-geheim', null)), backup: null }]) assert.deepEqual(kept(book), book);
  });
});

it('another end keeps the value, for all that are named or none', () => {
  const later = good(withEnds(servers, ['web-01'], 'DB_PASSWORD', 'never'));
  assert.deepEqual(later.map(({ secrets }) => secrets['DB_PASSWORD']), [{ value: 'geheim-geheim', ends: '2027-06-30' }, { value: 'geheim-geheim', ends: 'never' }]);
  assert.deepEqual([withEnds(servers, ['web-01', 'web-09'], 'DB_PASSWORD', 'never'), withEnds(servers, ['web-01'], 'OTHER', 'never'), withEnds(servers, ['web-01'], 'DB_PASSWORD', '2027-02-30'), withSecret(two, ['web-01'], 'A', 'geheim-geheim', 'soon')], ['unknown', 'unknown', 'bad_secret', 'bad_secret']);
});

it('names every difference, and never a value', () => {
  const now = good(withServer(good(withSecret(servers, ['db-01'], 'NEW', 'only-here-now', null)), 'web-09', null));
  const moved = good(withLogin(good(withoutSecret(servers, ['web-01'], 'DB_PASSWORD')), 'web-01', { ...LOGIN, address: 'old.example' }));
  const then = good(withServer(good(withSecret(moved, ['db-01'], 'DB_PASSWORD', 'another-value', '2027-06-30')), 'cache-01', LOGIN));
  const seen = differencesOf(now, then);
  assert.deepEqual(seen, {
    brings: ['cache-01'], loses: ['web-09'], more_changes: 0, more_losing: 0, same: 0,
    changes: [
      { name: 'db-01', login: false, key: false, other: ['DB_PASSWORD'], brings: [], loses: ['NEW'] },
      { name: 'web-01', login: true, key: false, other: [], brings: [], loses: ['DB_PASSWORD'] },
    ],
  });
  assert.deepEqual(differencesOf(servers, servers), { brings: [], loses: [], changes: [], more_changes: 0, more_losing: 0, same: 2 });
  const again = good(withServer(good(withServer([], 'web-01', LOGIN)), 'db-01', null));
  assert.equal(differencesOf(two, again).changes[0]?.key, true, 'removed and added again, it has another key');
});
