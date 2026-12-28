/** Compiles src/ into an empty dist/, so a file deleted from src/ can't linger in the package. */
import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';

import { ROOT, TSC } from './lib/paths.ts';

rmSync(`${ROOT}/dist`, { recursive: true, force: true });
const { status } = spawnSync(process.execPath, [TSC, '-p', 'tsconfig.build.json'], { cwd: ROOT, stdio: 'inherit' });
process.exitCode = status ?? 1;
