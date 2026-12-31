/**
 * Signs logins for one run, as ssh-agent does: https://datatracker.ietf.org/doc/draft-ietf-sshm-ssh-agent/
 * It can name the public key and sign, and nothing else, so a script can log in as long as it runs, and never
 * has the key. The ssh-agent of the system would hide from the guard that ends all of a run on Linux.
 */
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import net from 'node:net';

import type { LoginKey } from '../core/servers/login.ts';
import { string, strings } from './bytes.ts';

const [FAILURE, LIST, KEYS, SIGN, SIGNED] = [5, 11, 12, 13, 14];
/** That of OpenSSH. */
const MAX_MESSAGE = 256 * 1024;
const SECRET_BYTES = 16;
/** Process, user and group, each in four bytes. */
const WHO_BYTES = 12;

export interface KeyService {
  close(): void;
}

export function answerTo(key: LoginKey, message: Uint8Array): Uint8Array {
  if (message[0] === LIST) return Buffer.concat([Buffer.from([KEYS, 0, 0, 0, 1]), string(key.blob), string('taskwarrant')]);
  const [blob, data] = message[0] === SIGN ? (strings(message.subarray(1), 2) ?? []) : [];
  if (blob === undefined || data === undefined || !Buffer.from(blob).equals(key.blob)) return Buffer.from([FAILURE]);
  return Buffer.concat([Buffer.from([SIGNED]), string(key.sign(data))]);
}

/**
 * `place` leads `ssh` to it: on Linux a socket. The programs of Git for Windows expect a file that names a port of this
 * computer and a secret. Only who can read the file gets in. That file needs the attribute "system" too, or they
 * don't look into it (tried on 2026-12-31). Null: it can't be opened there.
 */
export async function openKeyService(key: LoginKey, place: string, isWindows: boolean): Promise<KeyService | null> {
  const secret = isWindows ? randomBytes(SECRET_BYTES) : null;
  const open = new Set<net.Socket>();
  const server = net.createServer((socket) => {
    open.add(socket);
    socket.on('error', () => {});
    socket.once('close', () => open.delete(socket));
    talk(socket, key, secret);
  });
  const isOpen = await new Promise<boolean>((resolve) => {
    server.once('error', () => {
      resolve(false);
    });
    const opened = (): void => {
      resolve(true);
    };
    if (secret === null) server.listen(place, opened);
    else server.listen(0, '127.0.0.1', opened);
  });
  // Later ones too: Node throws what nobody listens to.
  server.on('error', () => {});
  const close = (): void => {
    server.close();
    for (const socket of open) socket.destroy();
  };
  if (!isOpen) return null;
  if (secret === null) return { close };
  const address = server.address();
  try {
    if (address === null || typeof address === 'string') throw new Error('no port');
    writeFileSync(place, `!<socket >${address.port} s ${inWords(secret)}\0`, { flag: 'wx', mode: 0o600 });
    return { close };
  } catch {
    close();
    return null;
  }
}

/** As Cygwin writes it: four numbers, each in its own byte order. */
const inWords = (secret: Buffer): string => [0, 4, 8, 12].map((at) => secret.readUInt32LE(at).toString(16).padStart(8, '0').toUpperCase()).join('-');

/** First, on Windows, both sides show the secret and say who they are. Then come messages, each with its length before it. */
function talk(socket: net.Socket, key: LoginKey, secret: Buffer | null): void {
  let waiting = Buffer.alloc(0);
  let expects: 'secret' | 'who' | 'messages' = secret === null ? 'messages' : 'secret';
  const take = (count: number): Buffer => {
    const taken = waiting.subarray(0, count);
    waiting = waiting.subarray(count);
    return taken;
  };
  socket.on('data', (chunk: Buffer) => {
    waiting = Buffer.concat([waiting, chunk]);
    if (expects === 'secret' && secret !== null && waiting.length >= SECRET_BYTES) {
      if (!timingSafeEqual(take(SECRET_BYTES), secret)) {
        socket.destroy();
        return;
      }
      socket.write(secret);
      expects = 'who';
    }
    if (expects === 'who' && waiting.length >= WHO_BYTES) {
      // The same back: nobody there looks at it.
      socket.write(take(WHO_BYTES));
      expects = 'messages';
    }
    while (expects === 'messages' && waiting.length >= 4) {
      const length = waiting.readUInt32BE(0);
      if (length === 0 || length > MAX_MESSAGE) {
        socket.destroy();
        return;
      }
      if (waiting.length < 4 + length) return;
      socket.write(string(answerTo(key, take(4 + length).subarray(4))));
    }
  });
}
