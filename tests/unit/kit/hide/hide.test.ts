import assert from 'node:assert/strict';
import { randomBytes, randomInt } from 'node:crypto';
import { describe, it } from 'node:test';

import { hide } from '../../../../src/kit/hide/index.ts';

const VALUE = 'pä$$ "wo\'rd/+1';
const DB = { name: 'DB', value: VALUE };
const base64 = (text: string): string => Buffer.from(text).toString('base64');

describe('a secret is found', () => {
  const KEY = `-----BEGIN KEY-----\n${base64('some long key, over several lines').match(/.{1,16}/g)?.join('\n') ?? ''}\n-----END KEY-----\n`;
  const cases: Readonly<Record<string, readonly [text: string, value: string]>> = {
    'as it is': [`a ${VALUE} b`, VALUE],
    'in JSON': [`{"a":${JSON.stringify(VALUE)}}`, VALUE],
    'in the JSON of Python': ['{"a":"p\\u00e4$$ \\"wo\'rd/+1"}', VALUE],
    'in a web address': [`https://x.test/?a=${encodeURIComponent(VALUE)}&b`, VALUE],
    'in a form': [`a=${encodeURIComponent(VALUE).replaceAll('%20', '+')}`, VALUE],
    'with small letters in the codes': [`a=${encodeURIComponent(VALUE).replaceAll(/%../g, (code) => code.toLowerCase())}`, VALUE],
    'as the password of an address': ['https://u:p%40ss&word%3DGeh%3Beim$1@h/', 'p@ss&word=Geh;eim$1'],
    'as a browser sends a form': ['q=a+b*c%7Ed%21e%27f%28g%29', 'a b*c~d!e\'f(g)'],
    'with only some letters as codes': ['ab%20cässwort', 'ab cässwort'],
    'with "/" left as it is, by Python': ['ab/cd%20ef/gh%2Bij', 'ab/cd ef/gh+ij'],
    'in the JSON of Go and PHP': ['{"a":"x\\u0026y\\/z\\u003cw-more"}', 'x&y/z<w-more'],
    'in Base64 in an address': ['a=' + encodeURIComponent(base64(VALUE + '??>>')), VALUE + '??>>'],
    'as "bash -x" shows it': ['+ login \'pä$$ "wo\'\\\'\'rd/+1\'', VALUE],
    'a key, whole': [KEY, KEY],
    'a key with the line ends of Windows': [KEY.replaceAll('\n', '\r\n'), KEY],
    'one line of a key': [`x ${KEY.split('\n')[1] ?? ''} y`, KEY],
  };
  for (const [name, [text, value]] of Object.entries(cases)) {
    it(name, () => {
      const hidden = hide(text, [{ name: 'DB', value }]);
      assert.match(hidden, /\[DB\]/);
      for (const part of value.split(/\s/).filter((one) => one.length > 3)) assert.ok(!hidden.includes(part), hidden);
    });
  }

  it('in Base64 alone, whole, however short it is', () => {
    for (const value of ['ab1!x', 'abc', 'x'.repeat(22), 'pä$$+/?>~', VALUE]) {
      for (const text of [base64(value), base64(`${value}\n`), base64(value).replaceAll('+', '-').replaceAll('/', '_')]) assert.equal(hide(`x ${text} y`, [{ name: 'DB', value }]), 'x [DB] y', value);
    }
  });

  it('in Base64 behind anything, also with broken lines and in the letters for web addresses', () => {
    for (let before = 0; before < 9; before++) {
      const shown = base64(`${'u'.repeat(before)}made-up-Zk3!x9?>~and more`);
      for (const text of [shown, shown.replaceAll('+', '-').replaceAll('/', '_'), shown.match(/.{1,7}/g)?.join('\r\n') ?? '']) {
        const hidden = hide(`x ${text} y`, [{ name: 'DB', value: 'made-up-Zk3!x9?>~' }]);
        assert.match(hidden, /^x [^]*\[DB\][^]* y$/, text);
        assert.ok(!Buffer.from(hidden.replaceAll(/\s|^x| y$/g, ''), 'base64').toString().includes('Zk3'), hidden);
      }
    }
  });
});

it('leaves everything else as it is', () => {
  const text = 'one\r\ntwo\n\nthree 😀 \u{0}\n';
  assert.equal(hide(text, [DB]), text);
  assert.equal(hide(text, []), text);
  assert.equal(hide(`${text}${VALUE}\n${text}`, [DB]), `${text}[DB]\n${text}`);
  assert.equal(hide('', [DB]), '');
});

it('two that overlap leave nothing of either, and the longer one hides the shorter', () => {
  const two = [{ name: 'A', value: 'abcdefgh' }, { name: 'B', value: 'efghijkl' }];
  assert.equal(hide('1abcdefghijkl2', two), '1[A][B]2');
  assert.equal(hide('1abcabcabc2', [{ name: 'A', value: 'abcabc' }]), '1[A]2');
  assert.ok(!/abc|def/.test(hide('x abcdef x', [{ name: 'A', value: 'abc' }, { name: 'B', value: 'abcdef' }])));
});

it('at the end the beginning of one is hidden too, also with half a letter, but not so little that it could be guessed', () => {
  const secrets = [{ name: 'DB', value: 'geheimpässwort' }];
  for (const text of ['geheimpä', 'geheimpäss\u{fffd}', 'geheimp%C3%A4s%', 'geheimp\\u00e4s\\u00', 'geheimpässw\n']) assert.equal(hide('it is ' + text, secrets).trimEnd(), 'it is [DB]', text);
  assert.equal(hide('it is geheimp', secrets), 'it is geheimp');
  assert.equal(hide('geheimpä is not at the end', secrets), 'geheimpä is not at the end');
});

it('finds the same as looking at every place, however a secret repeats itself', () => {
  const random = (length: number) => Array.from({ length }, () => 'ab'[randomInt(2)]).join('');
  for (let round = 0; round < 5_000; round++) {
    const [text, value] = [random(40), random(1 + randomInt(7))];
    const isHidden = Array.from(text, (_, at) => Array.from({ length: value.length }, (__, back) => at - back).some((from) => from >= 0 && text.startsWith(value, from)));
    const expected = Array.from(text, (char, at) => (isHidden[at] === true ? '*' : char)).join('').replaceAll(/\*+/g, '[S]');
    assert.equal(hide(text, [{ name: 'S', value }]), expected, `${text} ${value}`);
  }
});

it('random secrets at random places never appear, in any form', () => {
  const letters = 'abAB01 "\'\\/+%$ä€😀{}\t';
  const random = (length: number) => Array.from({ length }, () => [...letters][randomInt([...letters].length)]).join('');
  for (let round = 0; round < 2_000; round++) {
    const secrets = [random(12), random(20), randomBytes(12).toString('base64')].map((value, at) => ({ name: `S${at}`, value }));
    const forms = secrets.flatMap(({ value }) => [value, JSON.stringify(value).slice(1, -1), encodeURIComponent(value)]);
    const text = forms.map((form) => `${random(randomInt(5))}${form}`).join('');
    const hidden = hide(text, secrets);
    for (const form of forms) assert.ok(!hidden.includes(form), JSON.stringify({ text, form, hidden }));
  }
});

it('takes less than a second for a whole output and twenty secrets, however they repeat', () => {
  const long = Array.from({ length: 20 }, (_, at) => ({ name: `S${at}`, value: 'a'.repeat(3_000 + at) }));
  const random = Array.from({ length: 20 }, (_, at) => ({ name: `S${at}`, value: randomBytes(24).toString('base64') }));
  for (const [text, secrets] of [['a'.repeat(1024 * 1024), long], ['%61\\u0061ä'.repeat(100_000), long], ['some output\n'.repeat(90_000), random]] as const) {
    // Of the processor: how long it takes on the clock depends on what else runs.
    const began = process.cpuUsage();
    hide(text, secrets);
    const { user, system } = process.cpuUsage(began);
    assert.ok(user + system < 1_000_000, `${(user + system) / 1_000} ms`);
  }
});
