#!/usr/bin/env node
/** Entry point of `twarrantd`, the service. Like the entry of `twarrant`, it loads the rest only after the Node check. */
import { processIo } from '../cli/io.ts';
import { oldNodeLine } from '../cli/node-version.ts';

const problem = oldNodeLine(process.versions.node);
if (problem === null) {
  const [{ runCommand }, { stdioOf }, { daemonCommand }, { RUN_LIMITS, runScript }, { madeUpSecrets }, { randomUUID }] = await Promise.all([
    import('../cli/run-command.ts'), import('../cli/stdio.ts'), import('./command.ts'), import('../runner/index.ts'), import('../demo/index.ts'), import('node:crypto'),
  ]);
  const command = daemonCommand((run) => {
    // Ctrl+C, a polite kill, a closed terminal, and Ctrl+Break on Windows.
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) process.on(signal, run);
  });
  // The commands that it names are those of `twarrant`, which lies beside it.
  process.exitCode = await runCommand(command.name, command, process.argv.slice(2), {
    io: processIo,
    stdio: stdioOf(process),
    script: import.meta.dirname.replace(/daemon$/, 'cli/index.js'),
    terminal: () => null,
    browser: async () => false,
    runScript: (order, base, signal) => runScript(order, { base, host: process, secretOf: madeUpSecrets(randomUUID), limits: RUN_LIMITS }, signal),
    // Nothing of this side asks for it.
    interrupted: () => new AbortController().signal,
  });
} else {
  processIo.err(problem);
  process.exitCode = 1;
}
