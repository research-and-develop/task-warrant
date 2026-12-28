/**
 * Looks for what `JSON.parse` lets through. It runs only on text that
 * `JSON.parse` has accepted, so it finds tokens and doesn't check syntax. It
 * keeps its own stack: deep nesting can't exhaust the call stack.
 */
import type { JsonProblem } from './parse.ts';

/** An open object with the keys seen so far, or an open list. */
interface Open {
  readonly keys: Set<string> | null;
  /** In an object: the next string is a key. */
  expectsKey: boolean;
}

const NUMBER = /[-+.\deE]/;

export function scan(text: string, maxDepth: number): JsonProblem | null {
  const stack: Open[] = [];
  let at = 0;
  while (at < text.length) {
    const char = text.charAt(at);
    let end = at + 1;
    if (char === '"') {
      end = stringEnd(text, at);
      const problem = checkString(text.slice(at, end), stack.at(-1));
      if (problem !== null) return problem;
    } else if (char === '-' || (char >= '0' && char <= '9')) {
      end = numberEnd(text, at);
      if (!Number.isFinite(Number(text.slice(at, end)))) return 'number-out-of-range';
    } else if (!track(char, stack, maxDepth)) {
      return 'too-deep';
    }
    at = end;
  }
  return null;
}

/** Follows the nesting. False when it gets too deep. */
function track(char: string, stack: Open[], maxDepth: number): boolean {
  if (char === '{') stack.push({ keys: new Set(), expectsKey: true });
  else if (char === '[') stack.push({ keys: null, expectsKey: false });
  else if (char === '}' || char === ']') stack.pop();
  else if (char === ',') {
    const open = stack.at(-1);
    if (open !== undefined) open.expectsKey = open.keys !== null;
  }
  return stack.length <= maxDepth;
}

function checkString(token: string, open: Open | undefined): JsonProblem | null {
  // Decoded first: "a" and "\u0061" are the same key.
  const text = String(JSON.parse(token));
  if (!text.isWellFormed()) return 'broken-unicode';
  if (open === undefined || open.keys === null || !open.expectsKey) return null;
  if (open.keys.has(text)) return 'duplicate-key';
  open.keys.add(text);
  open.expectsKey = false;
  return null;
}

function stringEnd(text: string, start: number): number {
  let at = start + 1;
  while (at < text.length && text.charAt(at) !== '"') at += text.charAt(at) === '\\' ? 2 : 1;
  return at + 1;
}

function numberEnd(text: string, start: number): number {
  let at = start + 1;
  while (at < text.length && NUMBER.test(text.charAt(at))) at += 1;
  return at;
}
