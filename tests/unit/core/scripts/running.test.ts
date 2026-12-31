/** Arguments and output of a script that runs. The rest needs a real one: tests/unit/runner. */
import assert from 'node:assert/strict';
import { it } from 'node:test';

import { argumentsOf } from '../../../../src/core/scripts/arguments.ts';
import { environmentOf } from '../../../../src/core/scripts/environment.ts';
import { shortened } from '../../../../src/core/scripts/output.ts';
import { readScript } from '../../../../src/core/scripts/script.ts';
import { scriptText } from './support.ts';

const read = readScript({ text: scriptText({ more: ['# secret: DB_PASSWORD', '# arg: limit number 1 100', '# arg: kind one-of a b.c', '# arg: service name'] }), files: [] });
const { header } = read.ok ? read.script : assert.fail('it is right');
const GOOD = { limit: 5, kind: 'b.c', service: 'nginx' };
const wrong = (args: unknown) => {
  const parsed = argumentsOf(header).parse(args);
  return parsed.ok ? [] : parsed.problems.map(({ path }) => path);
};

it('takes every argument, as the script allows it, and no other', () => {
  assert.deepEqual(argumentsOf(header).parse(GOOD), { ok: true, value: GOOD });
  for (const limit of [0, 101, 1.5, '5', null]) assert.deepEqual(wrong({ ...GOOD, limit }), ['limit']);
  for (const kind of ['c', 'A', '', ['a']]) assert.deepEqual(wrong({ ...GOOD, kind }), ['kind']);
  for (const service of ['a b', '$(id)', '-x', 'a.b', '', 'x'.repeat(101), 'a\n']) assert.deepEqual(wrong({ ...GOOD, service }), ['service']);
  assert.deepEqual(wrong({ limit: 5, kind: 'a' }), ['service']);
  assert.deepEqual(wrong({ ...GOOD, PATH: '/x' }), ['']);
});

it('refuses the name of a variable that the script gets, because Bash would take its value when it reckons', () => {
  for (const service of ['DB_PASSWORD', 'ARG_LIMIT', 'TWARRANT_TARGET']) assert.deepEqual(wrong({ ...GOOD, service }), ['service'], service);
  for (const service of ['DB_PASSWORD_2', 'db_password', 'MY_ARG_LIMIT', 'ARG']) assert.deepEqual(wrong({ ...GOOD, service }), [], service);
});

it('a long output keeps its beginning and its end, and says how much is missing', () => {
  assert.equal(shortened('abc', 3), 'abc');
  assert.equal(shortened(`${'a'.repeat(50)}${'b'.repeat(50)}`, 10), 'aaaaa\n[... 90 characters left out ...]\nbbbbb');
  assert.ok(shortened('😀'.repeat(50), 11).isWellFormed());
});

it('no secret can have the name of a variable that every script gets', () => {
  const env = environmentOf({ target: 'a', args: { a: 1 }, secrets: {}, path: '', home: 'C:\\h', temp: 'C:\\t', systemRoot: 'C:\\W' });
  for (const name of [...Object.keys(env), 'PSModulePath']) assert.equal(readScript({ text: scriptText({ more: [`# secret: ${name.toUpperCase()}`] }), files: [] }).ok, false, name);
});
