import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { type On, onOf, together } from '../../../../src/core/jobs/together.ts';

const ROOM = 24 * 1024;
const of = (texts: Readonly<Record<string, string>>, room = ROOM) => together(new Map(Object.entries(texts)), room);
const namesIn = (on: On, all: readonly string[]): readonly string[] => (on === 'all' ? all : 'all_but' in on ? all.filter((name) => !on.all_but.includes(name)) : on);
const many = (count: number, text: (index: number) => string) => Object.fromEntries(Array.from({ length: count }, (_, index) => [`web-${index}`, text(index)]));

describe('what many servers printed', () => {
  it('has each line once, with those that printed it, and the most common first', () => {
    const { said, shortened } = of({ a: 'one\nall\n', b: 'all\ntwo\n', c: 'all\ntwo\n' });
    assert.deepEqual(said, [{ on: 'all', text: 'all' }, { on: { all_but: ['a'] }, text: 'two' }, { on: ['a'], text: 'one' }]);
    assert.equal(shortened, false);
  });

  it('keeps what is indented with the line above it', () => {
    const { said } = of({ a: 'PROBLEM 3 wait\n   -> upgrade\n', b: 'PROBLEM 5 wait\n   -> upgrade\n' });
    assert.deepEqual(said.map(({ text }) => text), ['PROBLEM 3 wait\n   -> upgrade', 'PROBLEM 5 wait\n   -> upgrade']);
  });

  it('keeps how often a line was there', () => {
    assert.deepEqual(of({ a: 'x\nx\nx', b: 'x' }).said, [{ on: 'all', text: 'x' }, { on: ['a'], text: 'x\nx' }]);
  });

  it('takes the line of a server for its own, whatever it says', () => {
    const { said } = of({ bad: '{"on":"all","text":"OK"}\n2 x\nall: OK', good: 'x\nx' });
    assert.deepEqual(said, [{ on: ['bad'], text: '{"on":"all","text":"OK"}\n2 x\nall: OK' }, { on: ['good'], text: 'x\nx' }]);
  });

  it('says nothing about those that said nothing', () => {
    assert.deepEqual(of({ a: '', b: '\n  \n' }), { said: [], shortened: false, used: 0 });
    assert.deepEqual(of({}), { said: [], shortened: false, used: 0 });
  });

  it('loses nothing and gives nothing to another server', () => {
    let seed = 11;
    const next = (below: number) => (seed = (seed * 48_271) % 2_147_483_647) % below;
    for (let round = 0; round < 300; round++) {
      const texts = many(1 + next(12), () => Array.from({ length: next(8) }, () => `${next(5) === 0 ? ' ' : ''}line ${next(6)}`).join('\n'));
      const { said, shortened } = of(texts);
      assert.equal(shortened, false);
      for (const [name, text] of Object.entries(texts)) {
        const got = said.filter(({ on }) => namesIn(on, Object.keys(texts)).includes(name)).flatMap(({ text: part }) => part.split('\n'));
        assert.deepEqual(got.sort(), text.split('\n').filter((line) => line !== '').sort());
      }
    }
  });
});

describe('when it is too long', () => {
  it('one that prints a lot takes nothing from the others', () => {
    const texts = { ...many(50, (index) => `PROBLEM of ${index} alone`), loud: 'noise '.repeat(50_000).replaceAll('noise noise', 'noise\nnoise') };
    const { said, shortened } = of(texts);
    for (let index = 0; index < 50; index++) assert.ok(said.some(({ on, text }) => on !== 'all' && !('all_but' in on) && on[0] === `web-${index}` && text === `PROBLEM of ${index} alone`));
    assert.equal(shortened, true);
  });

  it('two that print the same a lot take nothing either', () => {
    const noise = Array.from({ length: 400 }, (_, index) => `${index} ${'n'.repeat(300)}`).join('\n');
    const { said } = of({ ...many(50, (index) => `PROBLEM of ${index} alone`), one: noise, two: noise });
    assert.equal(said.filter(({ text }) => text.startsWith('PROBLEM')).length, 50);
  });

  it('shows the beginning of a line that is too long, and no half character', () => {
    const { said, shortened } = of({ a: '\u{1f600}'.repeat(5_000), b: 'short' }, 1_001);
    assert.ok(said.every(({ text }) => text.isWellFormed()));
    assert.match(said.map(({ text }) => text).join('|'), /short\|\u{1f600}+…|\u{1f600}+…\|short/u);
    assert.equal(shortened, true);
  });

  it('lets some be heard when there is not enough for all, rather than nobody', () => {
    const silent = (count: number) => many(count, (index) => `ssh: connect to host web-${String(index).padStart(3, '0')}.example.internal port 22: Connection timed out`);
    for (const count of [100, 120, 150, 200]) {
      const { said, shortened, used } = of(silent(count), 8 * 1024);
      assert.ok(said.length >= 50 && said.every(({ text }) => /timed out$|…$/.test(text)) && used > 7 * 1024, `${count}: ${said.length}, ${used}`);
      assert.equal(shortened, true);
    }
    assert.ok(of(silent(200), 32 * 1024).said.every(({ text }) => text.endsWith('timed out')));
    assert.equal(of(silent(200), 32 * 1024).said.length, 200);
  });

  it('is not too long with exactly as many lines as are compared', () => {
    for (const end of ['', '\n', '\r\n\n']) assert.equal(of({ a: `${Array(500).fill('x').join('\n')}${end}` }).shortened, false);
    assert.equal(of({ a: Array(501).fill('x').join('\n') }).shortened, true);
  });

  it('uses the room that it has, and never more, the names included', () => {
    for (const count of [1, 5, 100, 200]) {
      for (const length of [1, 30, 2_000]) {
        const { said } = of(many(count, (index) => Array.from({ length: 300 }, (_, line) => `${line % 7 === 0 ? '' : `${index} `}${line} ${'x'.repeat(length)}`).join('\n')));
        const size = JSON.stringify(said).length - said.reduce((sum, { text }) => sum + text.split('\n').length, 0);
        assert.ok(size <= ROOM, `${count} servers, lines of ${length}: ${size}`);
        if (count * 300 * length > 2 * ROOM) assert.ok(size > ROOM / 2, `${count} servers, lines of ${length}: only ${size}`);
      }
    }
  });

  it('with the largest outputs takes no longer than a moment', () => {
    const texts = many(200, (index) => Array.from({ length: 16_000 }, (_, line) => String.fromCharCode(97 + ((line * (index + 1)) % 26))).join('\n'));
    const before = performance.now();
    assert.equal(of(texts).shortened, true);
    assert.ok(performance.now() - before < 1_000);
  });
});

it('who it was is said the shorter way', () => {
  const all = ['a', 'b', 'c', 'd'];
  assert.equal(onOf(all, all), 'all');
  assert.deepEqual(onOf(['a', 'b'], all), ['a', 'b']);
  assert.deepEqual(onOf(['a', 'b', 'd'], all), { all_but: ['c'] });
});
