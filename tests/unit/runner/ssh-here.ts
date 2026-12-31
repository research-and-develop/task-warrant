/** What the `ssh` of this computer can do. */
import { execFileSync } from 'node:child_process';

import { programFor } from '../../../src/runner/programs.ts';
import { hostWith, ON_WINDOWS } from './support.ts';

const SSH = programFor('bash', hostWith())?.find(ON_WINDOWS ? 'ssh.exe' : 'ssh') ?? 'ssh';
/** Ubuntu 24.04 has an older one, which knows another hybrid exchange than our server for tests. */
export const KIND = execFileSync(SSH, ['-Q', 'kex'], { encoding: 'utf8' }).includes('mlkem768x25519-sha256') ? 'hybrid' : 'old';
