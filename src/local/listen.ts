/** The service's end of the pipe. Nobody is heard here before they have proven who they are. */
import { randomBytes } from 'node:crypto';
import { rmSync } from 'node:fs';
import net from 'node:net';
import { createSecureContext, type SecureContext, TLSSocket } from 'node:tls';

import { addressOf } from './address.ts';
import { type Channel, type ChannelEvents, channelOver } from './channel.ts';
import { Door } from './door.ts';
import { type DataFolder, ON_WINDOWS } from './folder.ts';
import { isCurrentKey, readKey } from './keys.ts';
import { codeOf, LocalProblem } from './problem.ts';
import { SUITE } from './secure.ts';

export interface Visitor {
  readonly identity: string;
  readonly channel: Channel;
  /** False as soon as the key was removed or replaced. */
  isCurrent(): boolean;
}

export interface Listener {
  /** Lets nobody in any more. Resolves when every connection is closed. */
  close(): Promise<void>;
}

/** How many may be proving who they are, strangers and then for each name, and how long that may take. */
export const UNPROVEN: { readonly atOnce: number; readonly ms: number } = { atOnce: 64, ms: 5_000 };

/** Only for the holder of the folder's claim: it removes the socket a crash left behind. */
export function listen(folder: DataFolder, welcome: (visitor: Visitor) => ChannelEvents, unproven = UNPROVEN): Promise<Listener> {
  const address = addressOf(folder);
  if (!ON_WINDOWS) rmSync(address, { force: true });
  const context = createSecureContext(SUITE);
  const sockets = new Set<net.Socket>();
  const door = new Door<net.Socket>(unproven.atOnce);

  const server = net.createServer((raw) => {
    sockets.add(raw);
    door.enter(raw);
    const timer = setTimeout(() => raw.destroy(), unproven.ms);
    const settled = () => {
      clearTimeout(timer);
      door.leave(raw);
    };
    raw.on('error', () => {});
    raw.once('close', () => {
      settled();
      sockets.delete(raw);
    });
    prove(raw, context, folder, {
      recognised: (identity) => {
        door.recognise(raw, identity);
      },
      welcome: (visitor) => {
        settled();
        return welcome(visitor);
      },
    });
  });

  return new Promise((resolve, reject) => {
    server.once('error', (error) => {
      const why = codeOf(error) === 'EADDRINUSE' ? 'another program has taken its name' : (codeOf(error) ?? 'unknown reason');
      reject(new LocalProblem(`can't listen for agents: ${why}`));
    });
    server.listen(address, () => {
      server.on('error', () => {});
      resolve({
        close: () =>
          new Promise((done) => {
            server.close(() => {
              done();
            });
            for (const socket of sockets) socket.destroy();
          }),
      });
    });
  });
}

interface Proof {
  /** The name exists, and unless the key is right this connection ends before the next one is looked at. */
  recognised(identity: string): void;
  welcome(visitor: Visitor): ChannelEvents;
}

/**
 * The first bytes that arrive decrypted are the proof. The name counts only if
 * the key was asked for on this very connection: with a session kept from an
 * earlier one, TLS on Linux lets a client in without asking (tried on Node 24.16.0).
 */
function prove(raw: net.Socket, context: SecureContext, folder: DataFolder, { recognised, welcome }: Proof): void {
  let asked: { readonly identity: string; readonly key: Uint8Array } | null = null;
  let events: ChannelEvents | null = null;
  // A variable, because Node's types list `pskCallback` only for a whole server.
  const options = {
    isServer: true,
    secureContext: context,
    pskCallback(_: TLSSocket, identity: string) {
      const key = readKey(folder, identity);
      asked = key === null ? null : { identity, key };
      // Not a moment later: in a flood, many others arrive before the next turn. TLS
      // compares the key right after this, and whoever has a wrong one is gone at once.
      if (key !== null) recognised(identity);
      // An unknown name fails exactly like a wrong key.
      return key ?? randomBytes(32);
    },
  };
  const socket = new TLSSocket(raw, options);
  const end = () => {
    socket.destroy();
    raw.destroy();
  };
  socket.on('error', end);
  socket.once('close', () => events?.closed());
  socket.on('data', (chunk: Uint8Array) => {
    if (events === null) {
      const proven = asked;
      if (proven === null) {
        end();
        return;
      }
      events = welcome({ identity: proven.identity, channel: channelOver(socket), isCurrent: () => isCurrentKey(folder, proven.identity, proven.key) });
    }
    events.bytes(chunk);
  });
}
