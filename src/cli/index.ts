#!/usr/bin/env node
/**
 * Entry point of the `twarrant` executable. The rest loads only after the Node
 * check, so an older Node says what is wrong instead of failing on an import.
 */
import { processIo } from './io.ts';
import { oldNodeLine } from './node-version.ts';

const problem = oldNodeLine(process.versions.node);
if (problem === null) {
  const { main } = await import('./main.ts');
  process.exitCode = await main(process.argv.slice(2), processIo);
} else {
  processIo.err(problem);
  process.exitCode = 1;
}
