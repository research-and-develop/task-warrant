import { createHash } from 'node:crypto';
import path from 'node:path';

import { type DataFolder, ON_WINDOWS } from './folder.ts';
import { LocalProblem } from './problem.ts';

/** What the smallest system takes, macOS, with its closing zero. A longer path fails there with a riddle. */
const LONGEST_SOCKET = 103;

/** Where the service of this folder listens. The name of a pipe is no secret: the keys protect it. */
export function addressOf(folder: DataFolder): string {
  if (ON_WINDOWS) return `\\\\.\\pipe\\taskwarrant-${createHash('sha256').update(folder.path).digest('hex').slice(0, 32)}`;
  const socket = path.join(folder.path, 'service.sock');
  if (Buffer.byteLength(socket) > LONGEST_SOCKET) throw new LocalProblem(`the path ${folder.path} is too long for a socket: choose a shorter one with --data`);
  return socket;
}
