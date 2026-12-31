/** Each comparison is broken alone, in an answer that is right in everything else, the signature included. */
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { describe, it } from 'node:test';

import { isUsedBy, keyMade, madeSchema, usedSchema } from '../../../src/sign-in/passkey.ts';
import { Authenticator, type Kind, ORIGIN, type Twist } from './authenticator.ts';

const CHALLENGE = Buffer.alloc(32, 5).toString('base64url');
const EXPECTED = { challenge: CHALLENGE, origin: ORIGIN };
const KINDS: readonly Kind[] = ['ES256', 'Ed25519', 'RS256'];
const mine = new Authenticator();

/** What both kinds of answer have in common, in the words of the browser. */
const WRONG: Readonly<Record<string, Twist>> = {
  'the question of somebody else': { client: { challenge: Buffer.alloc(32, 6).toString('base64url') } },
  'the same question written differently': { client: { challenge: `${CHALLENGE}=` } },
  'a page on another port': { client: { origin: 'http://localhost:27615' } },
  'a page without a port': { client: { origin: 'http://localhost' } },
  'https': { client: { origin: 'https://localhost:27613' } },
  'an address that only begins like ours': { client: { origin: `${ORIGIN}.example.test` } },
  'inside a page of somebody else': { client: { crossOrigin: true } },
  'inside another page, said in the older way': { client: { crossOrigin: undefined, topOrigin: 'http://example.test' } },
  'crossOrigin as a text': { client: { crossOrigin: 'false' } },
  'a field twice': { client: `{"type":"webauthn.get","type":"webauthn.create","challenge":"${CHALLENGE}","origin":"${ORIGIN}"}` },
  'no object': { client: '[]' },
  'no JSON': { client: 'localhost' },
  'nothing': { client: ' ' },
  'another name': { host: 'example.test' },
  'nobody was there': { flags: 0b100_0100 },
  'no finger, no face and no PIN': { flags: 0b100_0001 },
  'neither of them': { flags: 0b100_0000 },
  'a copy of what can\'t be copied': { flags: 0b101_0101 },
};

describe('a passkey that was used', () => {
  it('counts with each kind of key', () => {
    for (const kind of KINDS) {
      const it = new Authenticator(kind);
      assert.equal(isUsedBy(it.stored, it.use(CHALLENGE), EXPECTED), true, kind);
    }
  });

  it('counts for one that has copies on other devices, or may have them', () => {
    for (const flags of [0b1101, 0b1_1101]) assert.equal(isUsedBy(mine.stored, mine.use(CHALLENGE, { flags }), EXPECTED), true);
  });

  it('counts whatever else the browser says, and when it leaves out crossOrigin', () => {
    for (const client of [{ other_keys_can_be_added_here: 'x' }, { crossOrigin: undefined }, { tokenBinding: { status: 'supported' } }]) assert.equal(isUsedBy(mine.stored, mine.use(CHALLENGE, { client }), EXPECTED), true);
  });

  for (const [what, twist] of [...Object.entries(WRONG), ['made instead of used', { client: { type: 'webauthn.create' } }], ['no type', { client: { type: undefined } }]] as const) {
    it(`doesn't count: ${what}`, () => {
      assert.equal(isUsedBy(mine.stored, mine.use(CHALLENGE, twist), EXPECTED), false);
    });
  }

  it('doesn\'t count with the signature of another key, of another text, or none', () => {
    const other = new Authenticator('ES256', mine.id);
    const answer = mine.use(CHALLENGE);
    for (const wrong of [other.use(CHALLENGE), { ...answer, signature: mine.use('x').signature }, { ...answer, signature: 'AAAA' }, { ...answer, signature: '' }, { ...answer, id: `${mine.id.startsWith('_') ? 'A' : '_'}${mine.id.slice(1)}` }]) {
      assert.equal(isUsedBy(mine.stored, wrong, EXPECTED), false);
    }
  });

  it('doesn\'t count when a single bit of it is another one', () => {
    const answer = mine.use(CHALLENGE);
    for (const part of ['client', 'authenticator', 'signature'] as const) {
      const bytes = Buffer.from(answer[part], 'base64url');
      for (let at = 0; at < bytes.length; at++) {
        const changed = Buffer.from(bytes);
        changed[at] = (changed[at] ?? 0) ^ 1;
        assert.equal(isUsedBy(mine.stored, { ...answer, [part]: changed.toString('base64url') }, EXPECTED), false, `${part} at ${at}`);
      }
    }
  });

  it('is checked with the kind of key that was kept, and with no other', () => {
    for (const kind of KINDS) for (const said of KINDS) {
      const it = new Authenticator(kind);
      assert.equal(isUsedBy({ ...it.stored, algorithm: said }, it.use(CHALLENGE), EXPECTED), kind === said, `${kind} kept as ${said}`);
    }
  });
});

describe('a passkey that was made', () => {
  it('gives its key, in each kind', () => {
    for (const kind of KINDS) {
      const it = new Authenticator(kind);
      assert.deepEqual(keyMade(it.make(CHALLENGE), EXPECTED), it.stored, kind);
    }
  });

  for (const [what, twist] of [...Object.entries(WRONG), ['used instead of made', { client: { type: 'webauthn.get' } }], ['no key in it', { flags: 0b101 }]] as const) {
    it(`gives none: ${what}`, () => {
      assert.equal(keyMade(mine.make(CHALLENGE, twist), EXPECTED), null);
    });
  }

  it('gives none when the id, the kind or the key is not the one that was made', () => {
    const made = mine.make(CHALLENGE);
    const spki = (keys: { readonly publicKey: { export(options: { format: 'der'; type: 'spki' }): Buffer } }) => keys.publicKey.export({ format: 'der', type: 'spki' }).toString('base64url');
    const weak = spki(generateKeyPairSync('rsa', { modulusLength: 1024 }));
    const huge = { ...made, algorithm: -257, key: spki(generateKeyPairSync('rsa', { modulusLength: 4104 })) };
    const [otherCurve, newer] = [spki(generateKeyPairSync('ec', { namedCurve: 'P-384' })), spki(generateKeyPairSync('ed448'))];
    for (const wrong of [
      { ...made, id: new Authenticator().id }, { ...made, id: made.id.slice(0, 20) }, { ...made, authenticator: made.authenticator.slice(0, 60) }, { ...made, authenticator: '' },
      { ...made, algorithm: -8 }, { ...made, algorithm: -257 }, { ...made, algorithm: -35 }, { ...made, algorithm: 0 },
      { ...made, key: otherCurve }, { ...made, key: '' }, { ...made, key: 'AAAA' }, { ...made, algorithm: -257, key: weak }, huge, { ...made, algorithm: -8, key: newer },
    ]) assert.equal(keyMade(wrong, EXPECTED), null);
  });
});

it('only takes texts of base64url, and none that is too long', () => {
  const [used, made] = [mine.use(CHALLENGE), mine.make(CHALLENGE)];
  assert.ok(usedSchema.parse(used).ok && madeSchema.parse(made).ok);
  for (const change of [{ id: '' }, { id: 'a+b' }, { id: 'a'.repeat(1_365) }, { client: 'a'.repeat(4_097) }, { signature: 'a\n' }, { more: 1 }, { authenticator: undefined }]) assert.equal(usedSchema.parse({ ...used, ...change }).ok, false);
  for (const change of [{ algorithm: 1.5 }, { algorithm: '-7' }, { key: 'a'.repeat(1_401) }]) assert.equal(madeSchema.parse({ ...made, ...change }).ok, false);
});
