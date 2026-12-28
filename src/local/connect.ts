/** The other end of the pipe: an agent's or the operator's. Nothing is sent before the service has proven itself. */
import { randomInt } from 'node:crypto';
import net from 'node:net';
import { setTimeout as pause } from 'node:timers/promises';
import { connect as connectSecurely, type TLSSocket } from 'node:tls';

import { addressOf } from './address.ts';
import { type Channel, type ChannelEvents, channelOver } from './channel.ts';
import type { DataFolder } from './folder.ts';
import { readKey } from './keys.ts';
import { codeOf } from './problem.ts';
import { SUITE } from './secure.ts';

export type Connected =
  | { readonly ok: true; readonly channel: Channel }
  | { readonly ok: false; readonly reason: NotConnected };

/**
 * `not_running`: nobody is there. `no_answer`: somebody is, but too busy, suspended or
 * dying, so jobs may well be running. `not_accepted`: there is no key, or whoever
 * answered doesn't know it.
 */
export type NotConnected = 'not_running' | 'no_answer' | 'not_accepted';

type Attempt = Connected | { readonly ok: false; readonly reason: 'dropped' };

const LIMIT_MS = 5_000;

export async function connect(folder: DataFolder | null, identity: string, events: ChannelEvents, limitMs = LIMIT_MS): Promise<Connected> {
  const giveUp = performance.now() + limitMs;
  let left = limitMs;
  while (left > 0) {
    // Read every time: the key may have been made or replaced meanwhile.
    const key = folder === null ? null : readKey(folder, identity);
    if (folder === null || key === null) return { ok: false, reason: 'not_accepted' };
    const attempt = await tryOnce(addressOf(folder), { identity, psk: key }, events, left);
    if (attempt.ok || attempt.reason !== 'dropped') return attempt;
    // The service had too many at the door. The next try can get through.
    await pause(randomInt(20, 80));
    left = giveUp - performance.now();
  }
  return { ok: false, reason: 'no_answer' };
}

function tryOnce(address: string, proof: { readonly identity: string; readonly psk: Uint8Array }, events: ChannelEvents, limitMs: number): Promise<Attempt> {
  return new Promise((resolve) => {
    let isOpen = false;
    let failure: Attempt = { ok: false, reason: 'dropped' };
    const raw = net.connect(address);
    const socket: TLSSocket = connectSecurely({
      ...SUITE,
      socket: raw,
      pskCallback: () => proof,
      // The key is the only proof. Whoever shows a certificate instead is not our service, whatever it says.
      // Said outright, or NODE_TLS_REJECT_UNAUTHORIZED=0 in the environment would switch it off.
      rejectUnauthorized: true,
      ca: [],
      checkServerIdentity: () => new Error('only the key counts'),
    });
    const end = () => {
      socket.destroy();
      raw.destroy();
    };
    const fail = (error: unknown) => {
      failure = { ok: false, reason: reasonOf(codeOf(error)) };
      end();
    };
    const timer = setTimeout(() => {
      failure = { ok: false, reason: 'no_answer' };
      end();
    }, limitMs);
    raw.on('error', fail);
    socket.on('error', fail);
    socket.once('secureConnect', () => {
      clearTimeout(timer);
      isOpen = true;
      resolve({ ok: true, channel: channelOver(socket) });
    });
    socket.on('data', (chunk: Uint8Array) => {
      events.bytes(chunk);
    });
    socket.once('close', () => {
      clearTimeout(timer);
      if (isOpen) events.closed();
      else resolve(failure);
    });
  });
}

function reasonOf(code: string | null): 'not_running' | 'not_accepted' | 'dropped' {
  if (code === 'ENOENT' || code === 'ECONNREFUSED') return 'not_running';
  // The system's own words, such as ECONNRESET. Anything else is TLS that objects to who answered.
  return code !== null && /^E[A-Z0-9]+$/.test(code) ? 'dropped' : 'not_accepted';
}
