/** Compiles src/ into an empty dist/, so a file deleted from src/ can't linger in the package. */
import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';

import { ROOT, TSC } from './lib/paths.ts';

rmSync(`${ROOT}/dist`, { recursive: true, force: true });
// The script of the page apart: it sees a browser and not Node.
const parts = ['tsconfig.build.json', 'tsconfig.page.json'];
process.exitCode = parts.every((part) => spawnSync(process.execPath, [TSC, '-p', part], { cwd: ROOT, stdio: 'inherit' }).status === 0) ? 0 : 1;
