/**
 * OpenSSH looks for keys in the home that the system has on record, whatever HOME says
 * (tried on Linux on 2026-12-31). So a script would log in as the operator without a word. These stand
 * before the real ones, and give them settings that point to the home of the run.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const PROGRAMS = ['ssh', 'scp', 'sftp'] as const;

/** `real` finds a program by its full path, or gives null. */
export function writeOwnSsh(folder: string, home: string, real: (name: string) => string | null): void {
  mkdirSync(folder, { mode: 0o700 });
  const settings = path.join(folder, 'settings');
  const at = (name: string): string => `"${path.join(home, '.ssh', name).replaceAll('%', '%%')}"`;
  const lines = [...['id_ed25519', 'id_ecdsa', 'id_rsa'].map((name) => `IdentityFile ${at(name)}`), `UserKnownHostsFile ${at('known_hosts')}`];
  writeFileSync(settings, `${lines.join('\n')}\n`, { flag: 'wx', mode: 0o600 });
  for (const name of PROGRAMS) {
    const program = real(name);
    if (program !== null) writeFileSync(path.join(folder, name), `#!/bin/sh\nexec ${quoted(program)} -F ${quoted(settings)} "$@"\n`, { flag: 'wx', mode: 0o700 });
  }
}

const quoted = (text: string): string => `'${text.replaceAll('\'', '\'\\\'\'')}'`;
