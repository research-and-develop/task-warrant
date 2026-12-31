/** What `ssh` is told for one run: how to get to one server, and to no other. */
import type { Login } from '../core/servers/login.ts';

/** Classical and post-quantum together. By the names of all versions of OpenSSH that have them. */
export const HYBRID = ['mlkem768x25519-sha256', 'sntrup761x25519-sha512', 'sntrup761x25519-sha512@openssh.com'] as const;
/** The best of those before, for a server that has no other. */
const OLD = ['curve25519-sha256', 'curve25519-sha256@libssh.org', 'ecdh-sha2-nistp521', 'ecdh-sha2-nistp384'] as const;

export interface Places {
  /** Leads to the key service. */
  readonly keys: string;
  readonly knownHosts: string;
}

/** `known`: what this `ssh` can do. It refuses all settings with a name in them that it doesn't know. */
export function exchangesOf(isOld: boolean, known: readonly string[]): readonly string[] {
  const usable = [...HYBRID, ...(isOld ? OLD : [])].filter((name) => known.includes(name));
  // Then it says itself that it can't.
  return usable.length === 0 ? HYBRID.slice(-1) : usable;
}

/** For the first of two values with the same name `ssh` decides, so what stands in the settings of the system counts for nothing here. */
export function settingsFor(target: string, { user, address, port, isOld }: Login, places: Places, known: readonly string[]): string {
  return [
    `Host ${target}`,
    `HostName ${address}`,
    `Port ${port}`,
    `User ${user}`,
    `HostKeyAlias ${target}`,
    'Host *',
    `IdentityAgent ${quoted(places.keys)}`,
    'IdentityFile none',
    'PubkeyAuthentication yes',
    'PreferredAuthentications publickey',
    `UserKnownHostsFile ${quoted(places.knownHosts)}`,
    'GlobalKnownHostsFile none',
    'KnownHostsCommand none',
    'StrictHostKeyChecking yes',
    'VerifyHostKeyDNS no',
    'CheckHostIP no',
    'UpdateHostKeys no',
    `KexAlgorithms ${exchangesOf(isOld, known).join(',')}`,
    'BatchMode yes',
    'ConnectTimeout 15',
    'ServerAliveInterval 15',
    'ServerAliveCountMax 4',
    'ForwardAgent no',
    'ForwardX11 no',
    'ProxyCommand none',
    'ControlMaster no',
    'ControlPath none',
    'PermitLocalCommand no',
    // Without the greeting of the server. It also hides that the exchange didn't fit, so who wants to know that says so.
    'LogLevel ERROR',
    '',
  ].join('\n');
}

/** In one line of `known_hosts`. */
export const knownHost = (target: string, { identity }: Pick<Login, 'identity'>): string => `${target} ${identity}\n`;

/** `%` stands for something else there. */
export const quoted = (place: string): string => `"${place.replaceAll('\\', '/').replaceAll('%', '%%')}"`;
