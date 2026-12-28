/**
 * src/core and src/kit get the time and anything random as arguments, so a decision can be
 * replayed in a test. Node's own names are already missing there
 * (tsconfig.core.json); these belong to the language.
 */
import { guard } from './lib/rule.ts';
import { named } from './lib/syntax.ts';

const IMPURE: ReadonlySet<string> = new Set(['Date', 'Temporal', 'performance', 'random']);

guard({
  name: 'src/core and src/kit have no clock and no randomness',
  files: ['src/core/**/*.ts', 'src/kit/**/*.ts'],
  find: (file) => named(file, IMPURE),
  advice: 'take the current time or the random value as a parameter',
  bad: ['const now = Date.now();', 'const at = new Date();', 'const n = Math.random();', "const n = Math['random']();", 'const { random } = Math;'],
  good: ['const decide = (nowMs: number) => nowMs > 5;', "const text = 'Date';"],
});
