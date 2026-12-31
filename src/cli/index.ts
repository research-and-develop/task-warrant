#!/usr/bin/env node
/**
 * Entry point of the `twarrant` executable. The rest loads only after the Node
 * check, so an older Node says what is wrong instead of failing on an import.
 */
import { processIo } from './io.ts';
import { oldNodeLine } from './node-version.ts';

const problem = oldNodeLine(process.versions.node);
if (problem === null) {
  const [{ main }, { stdioOf }, { openTerminal }, { openInBrowser }, { interruptedBy }, { RUN_LIMITS, runScript }, { madeUpSecrets }, { randomUUID }] = await Promise.all([
    import('./main.ts'), import('./stdio.ts'), import('./terminal.ts'), import('../opener/index.ts'), import('./interrupted.ts'), import('../runner/index.ts'), import('../demo/index.ts'), import('node:crypto'),
  ]);
  process.exitCode = await main(process.argv.slice(2), {
    io: processIo,
    stdio: stdioOf(process),
    script: import.meta.filename,
    terminal: () => openTerminal(process),
    browser: (address) => openInBrowser(address, process),
    runScript: (order, base, signal) => runScript(order, { base, host: process, secretOf: madeUpSecrets(randomUUID), limits: RUN_LIMITS }, signal),
    interrupted: () => interruptedBy(process),
  });
} else {
  processIo.err(problem);
  process.exitCode = 1;
}
