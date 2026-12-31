/** The terminal seam with a stand-in for the streams. In a real terminal: tests/integration/sign-in.contract.test.ts. */
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { it } from 'node:test';

import { openTerminal } from '../../../src/cli/terminal.ts';

function host({ isTTY = [true, true, true] } = {}) {
  const log: string[] = [];
  const stdin = Object.assign(new EventEmitter(), { isTTY: isTTY[0], setRawMode: (raw: boolean) => { log.push(raw ? '<hide>' : '<give back>'); }, pause: () => { log.push('<pause>'); } });
  const out = (tty: boolean | undefined) => ({ isTTY: tty, rows: 24, columns: 80, write: (text: string) => { log.push(text); return true; } });
  const signals = new EventEmitter();
  const streams = { on: signals.on.bind(signals), off: signals.off.bind(signals), stdin, stdout: out(isTTY[1]), stderr: out(isTTY[2]) } as unknown as Parameters<typeof openTerminal>[0];
  return { log, streams, signals, types: (text: string) => { stdin.emit('data', Buffer.from(text)); }, end: () => { stdin.emit('end'); }, stdin };
}

it('there is none unless all three streams are one: output into a file would keep the secrets', () => {
  for (const isTTY of [[false, true, true], [true, false, true], [true, true, false]]) {
    const { streams, log } = host({ isTTY });
    assert.equal(openTerminal(streams), null);
    assert.deepEqual(log, []);
  }
});

it('hides the input before it asks, shows a star for each hidden character until Enter, and shows the rest', async () => {
  const { log, streams, types } = host();
  const terminal = openTerminal(streams) ?? assert.fail('no terminal');
  const secret = terminal.ask('Password: ', 'hidden');
  types('ge😀');
  types('\u{7f}h');
  types('\r');
  assert.equal(await secret, 'geh');
  const gone = '\b \b';
  assert.deepEqual(log.filter((text) => text !== ''), ['<hide>', 'Password: ', '***', gone.repeat(3), '\n']);
  log.length = 0;
  const name = terminal.ask('Name: ');
  types('ab');
  types('\u{7f}c\r');
  assert.equal(await name, 'ac');
  assert.equal(log.join(''), 'Name: ab\b \b\b \bac\n');
});

it('stars stay in their row, and none is left of a long password', async () => {
  const { log, streams, types } = host();
  const terminal = openTerminal(streams) ?? assert.fail('no terminal');
  const secret = terminal.ask('Password: ', 'hidden');
  types('x'.repeat(200));
  types('\r');
  assert.equal((await secret)?.length, 200);
  assert.equal(log.slice(1).join(''), `Password: ${'*'.repeat(69)}${'\b \b'.repeat(69)}\n`);
});

it('drops what was typed before a question', async () => {
  const { streams, types } = host();
  const terminal = openTerminal(streams) ?? assert.fail('no terminal');
  types('early\r');
  const answer = terminal.ask('Enter opens it: ');
  types('later\r');
  assert.equal(await answer, 'later');
});

it('Ctrl+C and a terminal that is gone are no answer', async () => {
  const { streams, types, end } = host();
  const terminal = openTerminal(streams) ?? assert.fail('no terminal');
  const stopped = terminal.ask('A: ');
  types('abc\u{3}');
  assert.equal(await stopped, null);
  const gone = terminal.ask('B: ');
  end();
  assert.equal(await gone, null);
  assert.equal(await terminal.ask('C: '), null, 'and it stays gone');
});

it('escapes what could act on the terminal, and draws in fixed colours', () => {
  const { log, streams } = host();
  const terminal = openTerminal(streams) ?? assert.fail('no terminal');
  terminal.say('a\u{1b}[2Jb');
  terminal.draw(['█ ▀']);
  assert.deepEqual(log.slice(1), ['a\\u{1b}[2Jb\n', '\u{1b}[38;5;16;48;5;231m█ ▀\u{1b}[0m\n']);
});

it('gives the terminal back: the first screen, the echo, and no listener left', () => {
  const { log, streams, stdin, signals } = host();
  const terminal = openTerminal(streams) ?? assert.fail('no terminal');
  terminal.aside();
  terminal.close();
  terminal.close();
  assert.deepEqual(log.slice(0, 5), ['<hide>', '\u{1b}[?1049h\u{1b}[2J\u{1b}[H', '\u{1b}[?1049l', '<give back>', '<pause>']);
  assert.equal(log.filter((text) => text.includes('1049l')).length, 1);
  assert.deepEqual([stdin.eventNames(), signals.eventNames()], [[], []]);
});

it('Ctrl+C and the end of the program are heard while nothing is asked, and during a question they are its answer', async () => {
  for (const act of ['key', 'SIGTERM', 'SIGHUP', 'SIGBREAK'] as const) {
    const { streams, types, signals } = host();
    const terminal = openTerminal(streams) ?? assert.fail('no terminal');
    const press = () => { if (act === 'key') types('\u{3}'); else signals.emit(act); };
    const answer = terminal.ask('A: ');
    press();
    assert.equal(await answer, null, act);
    const other = host();
    const waiting = openTerminal(other.streams) ?? assert.fail('no terminal');
    if (act === 'key') other.types('x\u{3}');
    else other.signals.emit(act);
    await waiting.interrupted;
    assert.equal(await waiting.ask('B: '), null, act);
  }
});

it('says whether more came after the answer, as when several lines are pasted', async () => {
  const { streams, types } = host();
  const terminal = openTerminal(streams) ?? assert.fail('no terminal');
  const asked = async (...chunks: string[]) => {
    const answer = terminal.ask('Secret: ', 'hidden');
    for (const chunk of chunks) types(chunk);
    assert.equal(await answer, 'one');
    return terminal.hadMore();
  };
  assert.deepEqual([await asked('one\r\n'), await asked('one\r', '\n'), await asked('one\ntwo\n'), await asked('one\r\n', 'two'), await asked('one\r')], [false, false, true, true, false]);
});

it('a line to be copied stays in one piece, and nothing in it moves the cursor', () => {
  const { log, streams } = host();
  const terminal = openTerminal(streams) ?? assert.fail('no terminal');
  terminal.exactly(`   ${'x '.repeat(100)}\u{1b}[2J`);
  assert.equal(log.at(-1), `   ${'x '.repeat(100)}\\u{1b}[2J\n`);
});
