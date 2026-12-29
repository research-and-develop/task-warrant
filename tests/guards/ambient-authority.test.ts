/** The ways to reach the network, files, other processes or a built-in without an import statement, which layering can't see. */
import { guard } from './lib/rule.ts';
import { named } from './lib/syntax.ts';

const BANNED: ReadonlySet<string> = new Set([
  ...['fetch', 'WebSocket', 'EventSource', 'XMLHttpRequest'],
  ...['eval', 'Function', 'WebAssembly'],
  ...['localStorage', 'sessionStorage'],
  ...['require', 'createRequire', 'getBuiltinModule', 'binding', 'dlopen', 'globalThis'],
]);

guard({
  name: 'no authority without an import',
  files: ['src/**/*.ts'],
  find: (file) => named(file, BANNED),
  except: { 'src/page/browser/page.ts': 'runs in the browser, and can only ask the service that it came from' },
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

/** `process` reads files and the environment, ends other processes and writes to stdout. */
guard({
  name: 'only the entry and the output seam use the process',
  files: ['src/**/*.ts'],
  find: (file) => named(file, new Set(['process'])),
  except: {
    'src/cli/index.ts': 'the entry: arguments, exit code, and hands the process to Stdio',
    'src/daemon/index.ts': 'the entry of the service: the same, and the signals that end it',
    'src/cli/io.ts': 'the seam for what a person reads',
  },
  advice: 'take what you need as an argument, as stdioOf() does',
  bad: ["process.loadEnvFile('.env');", "const socket = process.env['SSH_AUTH_SOCK'];", 'process.kill(1);', "process.execve('/bin/sh');", 'const { env } = process;'],
  good: ["const text = 'process';", 'const f = (host: Pick<NodeJS.Process, "pid">) => host.pid;'],
});
