/** contracts/v1/backup.md, with nothing of ours but the file: whoever has the key must get in without TaskWarrant too. */
import assert from 'node:assert/strict';
import { createDecipheriv, createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

import type { JsonObject } from '../lib/matching.ts';
import { place } from './lib/service-process.ts';

const FIXTURE = JSON.parse(readFileSync(new URL('../fixtures/v1/backup.json', import.meta.url), 'utf8')) as { recovery_key: string; file_name: string; file_base64: string; first_line: JsonObject; content: JsonObject };
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function keyOf(text: string): Buffer {
  const bits = [...text.replaceAll('-', '').slice(0, 52)].map((letter) => LETTERS.indexOf(letter).toString(2).padStart(5, '0')).join('');
  return Buffer.from(Array.from({ length: 32 }, (_, at) => Number.parseInt(bits.slice(8 * at, 8 * at + 8), 2)));
}

/** As the contract says it. */
function opened(file: Buffer, recoveryKey: string): { readonly line: JsonObject; readonly content: JsonObject } {
  const [key, begin] = [keyOf(recoveryKey), file.indexOf('\n') + 1];
  const line = JSON.parse(file.subarray(0, begin).toString()) as JsonObject;
  assert.equal(line['key'], createHash('sha256').update('taskwarrant recovery key\n').update(key).digest('hex').slice(0, 16));
  const decipher = createDecipheriv('aes-256-gcm', key, file.subarray(begin, begin + 12)).setAAD(file.subarray(0, begin)).setAuthTag(file.subarray(-16));
  return { line, content: JSON.parse(Buffer.concat([decipher.update(file.subarray(begin + 12, -16)), decipher.final()]).toString()) as JsonObject };
}

describe('backup contract v1', { concurrency: 2 }, () => {
  it('the example opens as the contract says', () => {
    assert.deepEqual(opened(Buffer.from(FIXTURE.file_base64, 'base64'), FIXTURE.recovery_key), { line: FIXTURE.first_line, content: FIXTURE.content });
  });

  it('the example comes back, and what is written then opens as the contract says', async (t) => {
    const { folder, twarrant, service, person } = place(t, 'a');
    assert.match(await service().ready, /serving, locked/);
    await person.setsUp();
    const copies = path.join(folder, '..', 'copies');
    mkdirSync(copies);
    writeFileSync(path.join(copies, FIXTURE.file_name), Buffer.from(FIXTURE.file_base64, 'base64'));
    const typing = person.runs('restore', copies);
    await person.signsIn(typing);
    await typing.shows('Recovery key:');
    typing.type(`${FIXTURE.recovery_key}\r`);
    const shown = await typing.shows('Enter brings it back');
    assert.match(shown, /^Made +\S+ \S+ on my-pc, number 12$/m);
    assert.match(shown, /^Brings back +db-01, web-01$/m);
    typing.type('\r');
    const { exitCode, output } = await typing.ended;
    assert.equal(exitCode, 0, output);
    const [written = ''] = readdirSync(copies).filter((name) => name !== FIXTURE.file_name);
    const { line, content } = opened(readFileSync(path.join(copies, written)), FIXTURE.recovery_key);
    assert.deepEqual([content, line['number'], written.startsWith(`taskwarrant-${String(line['vault'])}-000001-`)], [FIXTURE.content, 1, true]);
    await person.unlocks('a');
    const [db = ''] = twarrant('servers', '--json').stdout.split('\n');
    assert.deepEqual(JSON.parse(db), { name: 'db-01', login: null, secrets: ['DB_PASSWORD', 'OLD_TOKEN'], ends: { DB_PASSWORD: '2027-06-30', OLD_TOKEN: null } });
  });
});
