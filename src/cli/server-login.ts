/** How our key gets onto a server, and the login that proves it. */
import type { LoginResult } from '../core/servers/asked.ts';
import { destinationText, type ServerLogin } from '../core/servers/server.ts';
import type { FarDesk } from '../link/index.ts';
import { QUESTIONS, type Session } from './person.ts';
import type { Terminal } from './terminal.ts';

const WHY: Readonly<Record<Exclude<LoginResult, 'ready'>, string>> = {
  refused: 'The server doesn\'t take our key. Is the line there, whole, for the right user?',
  other_identity: 'ANOTHER SERVER answers there than the one you confirmed. If it was installed again: twarrant servers change',
  old_exchange: 'The server knows only the old encryption. "twarrant servers change" looks at it again, and asks whether that is all right.',
  unreachable: 'The server doesn\'t answer.',
  failed: 'The login didn\'t work.',
};

/** Tries until it works. False: somebody has enough, and the server stays as it was added or changed. `help` is for the first time that it is refused. */
export async function proveLogin({ terminal, interruption }: Session, desk: FarDesk, name: string, help: (() => void) | null): Promise<boolean> {
  let more = help;
  interruption.means(`stopped. To try the login again: twarrant servers check ${name}`);
  for (let asked = 0; asked < QUESTIONS; asked++) {
    terminal.say('Trying the login ...');
    const tried = await desk.ask('server', { do: 'try', name });
    if (tried.status !== 'tried') {
      terminal.say('The sign-in is over, so it could not be tried.');
      return false;
    }
    if (tried.is_new) terminal.say('This server was upgraded and can do the new encryption, so the exception for it is over.');
    if (tried.result === 'ready') return true;
    terminal.say('');
    terminal.say(WHY[tried.result]);
    if (tried.said !== '') terminal.say(`ssh says:  ${tried.said}`);
    if (tried.result === 'refused' && more !== null) {
      more();
      more = null;
    } else terminal.say('');
    if ((await terminal.ask('Enter tries again, Ctrl+C ends it: ')) === null) return false;
  }
  return false;
}

/** One command for the server, that can be pasted twice. */
export const forUser = (line: string): string => `k='${line}'; f=~/.ssh/authorized_keys; mkdir -p ~/.ssh && chmod 700 ~/.ssh && { grep -qxF "$k" "$f" 2>/dev/null || printf '\\n%s\\n' "$k" >> "$f"; } && chmod 600 "$f"`;

export function showLine(terminal: Terminal, line: string, { user }: ServerLogin): void {
  terminal.say('');
  terminal.say(`Let TaskWarrant in: log in to the server as ${user}, and paste this one line:`);
  terminal.say('');
  terminal.exactly(`   ${forUser(line)}`);
  terminal.say('');
  terminal.say('Or put this at the end of ~/.ssh/authorized_keys yourself:');
  terminal.say('');
  terminal.exactly(`   ${line}`);
  terminal.say('');
}

/**
 * Makes a user that only TaskWarrant uses, without a password, with our key and with sudo. Nothing changes when it
 * is pasted twice, and sudo doesn't read a file with a "." in its name, so a wrong one never counts.
 */
export const newUserBlock = (line: string, user: string): readonly string[] => [
  // With neither of them somebody is root already, or is told so.
  '$(command -v sudo || command -v doas) sh -eu <<\'END\'',
  '[ "$(id -u)" = 0 ] || { echo "this needs root"; exit 1; }',
  `user='${user}'`,
  `line='${line}'`,
  // Alpine has neither sudo nor useradd. What installs must not read the rest of this block as its input.
  'if ! command -v visudo >/dev/null; then',
  '  { apk add sudo || { apt-get update && apt-get install -y sudo; } || dnf install -y sudo; } </dev/null >/dev/null 2>&1 || { echo "install sudo first"; exit 1; }',
  'fi',
  'if ! id "$user" >/dev/null 2>&1; then',
  '  if command -v useradd >/dev/null; then useradd --create-home --shell /bin/sh "$user"; else adduser -D -s /bin/sh "$user"; fi',
  '  echo "$user:*" | chpasswd -e 2>/dev/null',
  'fi',
  'home=$(getent passwd "$user" | cut -d: -f6)',
  'group=$(id -gn "$user")',
  'install -d -m 700 -o "$user" -g "$group" "$home/.ssh"',
  'keys="$home/.ssh/authorized_keys"',
  'grep -qxF "$line" "$keys" 2>/dev/null || printf \'\\n%s\\n\' "$line" >> "$keys"',
  'chown "$user:$group" "$keys"',
  'chmod 600 "$keys"',
  `rule='/etc/sudoers.d/${sudoFile(user)}'`,
  'printf \'%s ALL=(ALL) NOPASSWD: ALL\\n\' "$user" > "$rule.new"',
  'chmod 440 "$rule.new"',
  'visudo -cqf "$rule.new" >/dev/null',
  'mv "$rule.new" "$rule"',
  'echo "ready: $user"',
  'END',
];

/** sudo skips files with a "." in their name. */
const sudoFile = (user: string): string => `taskwarrant-${user.replaceAll('.', '_')}`;

export function showBlock(terminal: Terminal, line: string, login: ServerLogin): void {
  terminal.say('');
  terminal.say(`Make the user ${login.user}: log in to ${destinationText({ ...login, user: 'you' }).slice('you@'.length)} as root or as somebody with sudo, and paste all of this. It works on Ubuntu, Debian, Alpine, Fedora, Rocky, Alma and the like, and installs sudo where it is missing:`);
  terminal.say('');
  for (const row of newUserBlock(line, login.user)) terminal.exactly(row);
  terminal.say('');
  terminal.say(`It ends with "ready: ${login.user}". That user has no password, and gets in only with this key, which only TaskWarrant has. It can do EVERYTHING on this server.`);
  terminal.say('');
}
