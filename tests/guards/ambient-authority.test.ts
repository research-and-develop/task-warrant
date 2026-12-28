/** The ways to reach the network, load code or import a built-in without an import statement, which layering can't see. */
import { guard } from './lib/rule.ts';
import { named } from './lib/syntax.ts';

const BANNED: ReadonlySet<string> = new Set([
  ...['fetch', 'WebSocket', 'EventSource', 'XMLHttpRequest'],
  ...['eval', 'Function', 'WebAssembly'],
  ...['require', 'createRequire', 'getBuiltinModule', 'binding', 'dlopen', 'globalThis'],
]);

guard({
  name: 'no authority without an import',
  files: ['src/**/*.ts'],
  find: (file) => named(file, BANNED),
  advice: 'import what you need, so that the layering guard can judge it',
  bad: [
    "fetch('https://example.test');",
    "globalThis['fetch']('x');",
    'new WebSocket(url);',
    "eval('1');",
    "new Function('return 1')();",
    "process.getBuiltinModule('node:net');",
    "process['getBuiltinModule']('node:net');",
    "const { getBuiltinModule: load } = process;",
  ],
  good: ["// fetch it\nconst text = 'fetch';", 'const prefetched = 1;'],
});
