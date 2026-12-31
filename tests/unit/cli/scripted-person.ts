/** Somebody at a terminal who answers each question as the test says. */
import assert from 'node:assert/strict';

import type { Terminal } from '../../../src/cli/terminal.ts';

/** A function gets all that was shown so far. */
type Answer = string | null | ((seen: string) => string | null | Promise<string | null>);

export function scriptedPerson(answers: readonly (readonly [question: RegExp, answer: Answer])[], size = { rows: 40, columns: 120 }) {
  const left = [...answers];
  const seen: string[] = [];
  /** What could be scrolled back to later. */
  const kept: string[] = [];
  const state = { isOpen: false, isAside: false, hadMore: false };
  const terminal: Terminal = {
    // Read each time, because a window can be made larger.
    get rows() { return size.rows; },
    get columns() { return size.columns; },
    interrupted: new Promise(() => {}),
    say: (line) => { seen.push(line); if (!state.isAside) kept.push(line); },
    exactly: (line) => { seen.push(line); if (!state.isAside) kept.push(line); },
    hadMore: async () => state.hadMore,
    async ask(question, how) {
      const [expected, answer] = left.shift() ?? assert.fail(`nobody expected: ${question}\n${seen.join('\n')}`);
      assert.match(question, expected, seen.join('\n'));
      seen.push(`${question}${how ?? ''}`);
      return typeof answer === 'function' ? answer(seen.join('\n')) : answer;
    },
    draw: (picture, beside = []) => { seen.push(...picture.map((row, at) => `${row}  ${beside[at] ?? ''}`)); },
    aside: () => { state.isAside = true; },
    back: () => { state.isAside = false; },
    close: () => { state.isOpen = state.isAside = false; },
  };
  return { seen, kept, state, left, open: () => { state.isOpen = true; return terminal; } };
}
