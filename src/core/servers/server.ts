import type { Header } from '../scripts/header.ts';
import type { Ends } from './ends.ts';

/** What may be written down about a server. None of these means anything to a shell, and none can be an option or bring a new line into the settings of `ssh`. */

/** A place for scripts to work: a server, or only a name for what a script reaches by itself. */
export interface ServerFacts {
  readonly name: string;
  /** Null: scripts can't log in there. */
  readonly login: ServerLogin | null;
  /** Names only. */
  readonly secrets: readonly string[];
  /** Until when each of them works. */
  readonly ends: Readonly<Record<string, Ends>>;
}

export interface ServerLogin {
  readonly user: string;
  readonly address: string;
  readonly port: number;
  /** The key that proves which server it is, as `<kind> <base64>`. */
  readonly identity: string;
  /** It knows only the old key exchange, and the operator allowed that. */
  readonly is_old: boolean;
}

export const USER = /^[A-Za-z_][A-Za-z0-9_.-]{0,31}$/;
/** A name or IPv4, or IPv6. */
export const ADDRESS = /^(?:[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?|(?=[^:]*:[^:]*:)[0-9A-Fa-f:]{2,39}(?:(?<=:)\d{1,3}(?:\.\d{1,3}){3})?)$/;
export const IDENTITY = /^[a-z0-9@.-]{1,64} [A-Za-z0-9+/]{16,8000}={0,2}$/;
export const MAX_PORT = 65_535;

/** Shorter ones can't be hidden for certain in what a script prints. */
export const MIN_SECRET = 8;
export const MAX_SECRET = 4_096;
/** One line, of anything that can be typed. */
export const SECRET_VALUE = /^[^\u0000-\u001f\u007f]*$/;

export const MAX_SERVERS = 200;
/** For each server. */
export const MAX_SECRETS = 20;

export interface Destination {
  readonly user: string;
  readonly address: string;
  readonly port: number;
}

/** `<user>@<address>[:<port>]`, with an IPv6 address in brackets. Null: it is none. */
export function destinationOf(text: string): Destination | null {
  const [, user = '', inBrackets, plain, port = '22'] = /^([^@]+)@(?:\[([^\]]+)\]|([^:[\]]+))(?::(\d{1,5}))?$/.exec(text) ?? [];
  const address = inBrackets ?? plain ?? '';
  const isIp6 = address.includes(':');
  if (!USER.test(user) || !ADDRESS.test(address) || isIp6 !== (inBrackets !== undefined)) return null;
  return Number(port) >= 1 && Number(port) <= MAX_PORT ? { user, address, port: Number(port) } : null;
}

export const destinationText = ({ user, address, port }: Destination): string => `${user}@${address.includes(':') ? `[${address}]` : address}${port === 22 ? '' : `:${port}`}`;

/** The name of a server, or a pattern in which `*` stands for any characters. */
export const SERVER_PATTERN = /^[a-z0-9.*-]{1,63}$/;

/** Piece after piece, so that no pattern takes long. */
export function fitsPattern(name: string, pattern: string): boolean {
  const [first = '', ...rest] = pattern.split('*');
  const last = rest.pop();
  if (last === undefined) return name === pattern;
  if (!name.startsWith(first)) return false;
  let at = first.length;
  for (const piece of rest) {
    const found = name.indexOf(piece, at);
    if (found < 0) return false;
    at = found + piece.length;
  }
  return name.length - last.length >= at && name.endsWith(last);
}

/** Where scripts can run now, as far as a decision needs it. `all`: whatever a script asks for, as in the demo. */
export interface Place {
  readonly name: string;
  readonly hasLogin: boolean;
  readonly secrets: 'all' | readonly string[];
}

/** Whether it has everything that this script needs. */
export const suits = ({ hasLogin, secrets }: Place, header: Pick<Header, 'login' | 'secrets'>): boolean =>
  (header.login === null || hasLogin) && (secrets === 'all' || header.secrets.every((name) => secrets.includes(name)));
