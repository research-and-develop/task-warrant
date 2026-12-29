#!/usr/bin/env node
/**
 * Entry point of the `twarrant` executable. The rest loads only after the Node
 * check, so an older Node says what is wrong instead of failing on an import.
 */
import { processIo } from './io.ts';
import { oldNodeLine } from './node-version.ts';

const problem = oldNodeLine(process.versions.node);
if (problem === null) {
  const [{ main }, { stdioOf }, { openTerminal }, { openInBrowser }] = await Promise.all([import('./main.ts'), import('./stdio.ts'), import('./terminal.ts'), import('../opener/index.ts')]);
  process.exitCode = await main(process.argv.slice(2), { io: processIo, stdio: stdioOf(process), script: import.meta.filename, terminal: () => openTerminal(process), browser: (address) => openInBrowser(address, process) });
} else {
  processIo.err(problem);
  process.exitCode = 1;
}
