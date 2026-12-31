/** Stands for a service that is killed while it runs a script. Started by run.test.ts with a folder and the lines of the script. */
import { RUN_LIMITS, runScript } from '../../../src/runner/index.ts';
import { scriptOf } from './support.ts';

const [base = '', body = ''] = process.argv.slice(2);
await runScript({ script: scriptOf(body), target: 'web-01', args: {}, secretOf: () => null, loginTo: () => null }, { base, host: process, limits: RUN_LIMITS }, new AbortController().signal);
