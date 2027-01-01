/** Looks at a server before anybody trusts it: which one answers there, whether the person's own `ssh` knows it, and what it can do. It logs in nowhere. */
import { createHash } from 'node:crypto';

import type { ScriptRun } from '../core/scripts/ended.ts';
import { readScript } from '../core/scripts/script.ts';
import { type Destination, destinationText, IDENTITY } from '../core/servers/server.ts';
import { findFolder, ownKnownHosts, runsIn } from '../local/index.ts';
import { HYBRID } from '../ssh/index.ts';
import type { CommandCall } from './command.ts';
import { dataFolder } from './options.ts';
import { answerTo, LEFT, QUESTIONS, type Session, Stopped, tooOften } from './person.ts';
import type { Terminal } from './terminal.ts';

export interface Seen {
  /** As `<kind> <base64>`. */
  readonly identity: string;
  /** What the person's own `ssh` has on record for this place. */
  readonly record: 'same' | 'other' | 'none';
  /** It knows only the key exchange of before. */
  readonly isOld: boolean;
}

/** In the order in which they are chosen, unless the person's own `ssh` knows another one. */
const KINDS = ['ssh-ed25519', 'ecdsa-sha2-nistp256', 'ecdsa-sha2-nistp384', 'ecdsa-sha2-nistp521', 'ssh-rsa'];
const NO_PROGRAM = 3;
const MARK = '=====';

/** What a server sends stands in lines of its own, and none of them can be a mark. */
const LOOK = `#!/usr/bin/env sh
# twarrant: server-look
# about: Which server answers at an address
# changes: nothing

for name in ssh ssh-keyscan ssh-keygen; do command -v "$name" >/dev/null || exit ${NO_PROGRAM}; done
ssh-keyscan -T 10 -p "$ARG_PORT" "$ARG_ADDRESS" 2>/dev/null
echo ${MARK}
if [ -f "$ARG_KNOWN" ]; then ssh-keygen -F "$ARG_PLACE" -f "$ARG_KNOWN" 2>/dev/null; fi
echo ${MARK}
able=$(ssh -Q kex | tr -d '\\r' | grep -xF ${HYBRID.map((name) => `-e ${name}`).join(' ')} | tr '\\n' ,)
[ -n "$able" ] || exit ${NO_PROGRAM}
ssh -o LogLevel=INFO -o "KexAlgorithms=\${able%,}" -o BatchMode=yes -o ConnectTimeout=10 -o StrictHostKeyChecking=yes \\
  -o UserKnownHostsFile=none -o GlobalKnownHostsFile=none -o ProxyCommand=none -p "$ARG_PORT" -l nobody "$ARG_ADDRESS" exit </dev/null 2>&1
exit 0
`;

export async function lookAt({ terminal, interruption }: Session, call: CommandCall, to: Destination): Promise<Seen> {
  const read = readScript({ text: LOOK, files: [] });
  const folder = findFolder(dataFolder(call.options));
  if (!read.ok || folder === null) throw new Error('our own script is wrong, or the folder is gone');
  const stop = new AbortController();
  void terminal.interrupted.then(() => {
    stop.abort();
  });
  interruption.means(`stopped. ${LEFT}`);
  terminal.say(`Looking at ${destinationText(to)} ...`);
  const args = { address: to.address, port: to.port, place: to.port === 22 ? to.address : `[${to.address}]:${to.port}`, known: ownKnownHosts() };
  const ran = await call.runScript({ script: read.script, target: 'example', args, secretOf: () => null, loginTo: () => null }, runsIn(folder), stop.signal);
  interruption.means(null);
  const seen = seenIn(ran);
  if (typeof seen === 'string') throw new Stopped(`${seen}. ${LEFT}`);
  return seen;
}

/** Or why nothing was seen. */
export function seenIn(ran: ScriptRun): Seen | string {
  const NO_SSH = 'this needs OpenSSH 8.9 or later on this computer, and on Windows that is Git for Windows. Install or update it';
  if (ran.ended === 'not_started') return ran.why === 'no_program' ? NO_SSH : `this computer can't run scripts (${ran.why}). "twarrant try" says more`;
  if (ran.exitCode === NO_PROGRAM) return NO_SSH;
  const [offered = [], known = [], exchange = []] = ran.output.split(new RegExp(`^${MARK}\r?\n`, 'm')).map((part) => part.split(/\r?\n/));
  const theirs = identitiesIn(offered).sort((a, b) => rank(a) - rank(b));
  const [first] = theirs;
  if (first === undefined) return 'no SSH server answers there. Is the address right, is the server on, and does its firewall let you in?';
  const taken = identitiesIn(known.filter((line) => line.startsWith('@revoked')));
  const ours = identitiesIn(known.filter((line) => !line.startsWith('@')));
  const same = theirs.find((identity) => ours.includes(identity) && !taken.includes(identity));
  const isOld = exchange.some((line) => /no matching key exchange/i.test(line));
  return { identity: same ?? first, record: same !== undefined ? 'same' : ours.length + taken.length === 0 ? 'none' : 'other', isOld };
}

/** The last two words of a line that isn't a comment. */
const identitiesIn = (lines: readonly string[]): string[] =>
  lines.filter((line) => !line.startsWith('#')).map((line) => line.trim().split(/\s+/).slice(line.startsWith('@') ? 2 : 1, line.startsWith('@') ? 4 : 3).join(' ')).filter((identity) => IDENTITY.test(identity) && rank(identity) >= 0);

const rank = (identity: string): number => KINDS.indexOf(identity.split(' ')[0] ?? '');

/** As `ssh-keygen -l` writes it. */
export function fingerprint(identity: string): string {
  const [kind = '', blob = ''] = identity.split(' ');
  const name = kind.startsWith('ecdsa') ? 'ECDSA' : kind.slice('ssh-'.length).toUpperCase();
  return `SHA256:${createHash('sha256').update(Buffer.from(blob, 'base64')).digest('base64').replace(/=+$/, '')}  (${name})`;
}

/** Which file of the server has it, for whoever wants to compare. */
const fileOf = (identity: string): string => `/etc/ssh/ssh_host_${identity.startsWith('ecdsa') ? 'ecdsa' : (identity.split(' ')[0] ?? '').slice('ssh-'.length)}_key.pub`;

/** Shows what was seen until somebody says that it is right. `before`: what TaskWarrant had on record. */
export async function confirmSeen(terminal: Terminal, { identity, record, isOld }: Seen, before: string | null = null): Promise<void> {
  const isSame = before === identity;
  terminal.say('');
  if (before !== null && !isSame) terminal.say(`Before     ${fingerprint(before)}`);
  terminal.say(`Identity   ${fingerprint(identity)}`);
  if (isSame) terminal.say('           The same as before.');
  else if (record === 'same') terminal.say('           The same as your own ssh has on record.');
  else if (record === 'none') {
    terminal.say('           Your own ssh doesn\'t know this server yet. To compare, run this on the server:');
    terminal.say('');
    terminal.exactly(`   ssh-keygen -lf ${fileOf(identity)}`);
  } else terminal.say('           NOT the one that your own ssh has on record. Either the server was installed again, or SOMEBODY ELSE ANSWERS THERE.');
  terminal.say('');
  if (isOld) {
    terminal.say('OLD ENCRYPTION: this server doesn\'t offer the new one. What goes to it, also the secrets of your scripts, could be recorded today and read one day by a quantum computer.');
    terminal.say('');
    terminal.say('Either its OpenSSH is older than 8.9: then upgrade it soon. Or its system has switched the new one off, as Rocky, Alma and Red Hat 9 do. Then run this there as root, and restart sshd:');
    terminal.say('');
    terminal.exactly('   update-crypto-policies --set DEFAULT:PQ');
    terminal.say('');
    terminal.say('After that, "twarrant servers check" ends the exception.');
    terminal.say('');
  }
  if (record === 'other' && !isSame) await isTyped(terminal);
  else await answerTo(terminal, 'Enter goes on, Ctrl+C ends it: ');
}

/** Enter alone is pressed too easily here. */
async function isTyped(terminal: Terminal): Promise<void> {
  for (let asked = 0; asked < QUESTIONS; asked++) {
    if ((await answerTo(terminal, 'Type "yes" if you know why, Ctrl+C ends it: ')).trim().toLowerCase() === 'yes') return;
  }
  throw tooOften();
}
