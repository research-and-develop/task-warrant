/** One line of the audit log, for a person. For a program there is `--json`. */
import type { AuditLine } from '../audit/index.ts';

type Kind<K extends AuditLine['kind']> = Extract<AuditLine, { readonly kind: K }>;

export const FACTOR = { code: 'signed in with a code', recovery_code: 'signed in with a RECOVERY CODE', passkey: 'signed in with a passkey', none: 'without a second factor' } as const;
export const FAILED = { wrong_password: 'wrong password', wrong_code: 'wrong code WITH THE RIGHT PASSWORD', wrong_passkey: 'wrong passkey WITH THE RIGHT PASSWORD' } as const;
export const CHANGED: Readonly<Record<string, string>> = {
  set_up: 'sign-in set up',
  password: 'password changed',
  second_factor_new: 'new second factor and recovery codes',
  second_factor_off: 'second factor turned OFF',
  passkey_added: 'passkey added',
  passkey_removed: 'passkey removed',
  app_removed: 'authenticator app removed: codes from it no longer count',
  not_saved: 'the change of the sign-in before this was not kept',
};

export const SCRIPTS = { trusted: 'trusted', untrusted: 'no longer trusted', not_saved: 'the change before this was not kept' } as const;

const SERVERS: Readonly<Record<string, string>> = { added: 'added', changed: 'changed, with another address, user or identity', removed: 'removed', secret_set: 'set on', secret_end: 'has another end on', secret_removed: 'removed from', not_saved: 'the change before this was not kept' };

/** Names only: the log has nothing else about them. */
export function serversText({ what, servers, secret }: { readonly what: string; readonly servers: readonly string[]; readonly secret: string | null }): string {
  const [how, which] = [SERVERS[what] ?? words(what), servers.join(', ')];
  return secret === null ? `server ${how}: ${which}` : what === 'not_saved' ? `secret ${secret}: ${how}` : `secret ${secret} ${how} ${which}`;
}

const BACKUP = { on: 'switched on', off: 'switched OFF', restored: 'brought back: it replaced all servers and secrets', not_saved: 'the change before this was not kept' } as const;
export const backupText = ({ what }: { readonly what: keyof typeof BACKUP }): string => `backup ${BACKUP[what]}`;

export function endingText({ secret, servers, ends, days }: { readonly secret: string; readonly servers: readonly string[]; readonly ends: string; readonly days: number }): string {
  return `secret ${secret} ${days > 0 ? `ends on ${ends}` : days === 0 ? 'ends TODAY' : `ENDED on ${ends}`}: ${servers.join(', ')}`;
}

export const words = (text: string): string => text.replaceAll('_', ' ');

export function auditText(line: AuditLine): string {
  switch (line.kind) {
    case 'job':
      return `${line.started}  ${line.client}  ${line.script}${line.checksum === null ? '' : ` (${line.checksum.slice(0, 12)})`} on ${line.target}: ${outcome(line)}  job ${line.job_id}`;
    case 'refusal':
      return `${line.last}  ${line.client}  ${refusal(line)}`;
    case 'event':
      return `${line.at}  ${event(line)}`;
  }
}

function outcome({ status, problem, exit_code: exitCode, started, ended, returned }: Kind<'job'>): string {
  if (ended === null) return 'no end recorded: it is running, or nobody knows what became of it';
  const took = `${((Date.parse(ended) - Date.parse(started)) / 1_000).toFixed(1)} s`;
  const why = problem === null ? '' : ` (${problem === 'exit_code' && exitCode !== null ? `exit code ${exitCode}` : words(problem)})`;
  return `${status}${why} after ${took}${returned === null ? '; something of it MAY STILL RUN' : ''}`;
}

function refusal({ call, reason, script, target, count, first }: Kind<'refusal'>): string {
  const about = script === null ? '' : `, ${script} on ${target ?? '?'}`;
  return `refused ${call}: ${words(reason)}${about}${count === 1 ? '' : `, ${count} times since ${first}`}`;
}

function event(line: Kind<'event'>): string {
  switch (line.event) {
    case 'session_opened':
      return `session opened for ${(line.agents ?? line.warrants).join(', ') || 'nobody'}, ${line.until === 'never' ? 'without an end' : `until ${line.until}`}${line.factor === null ? '' : `, ${FACTOR[line.factor]}`}`;
    case 'sign_in_changed':
      return CHANGED[line.what] ?? `sign-in changed: ${words(line.what)}`;
    case 'scripts_changed':
      return `scripts ${SCRIPTS[line.what]}: ${line.scripts.map(({ name, checksum }) => `${name} (${checksum.slice(0, 12)})`).join(', ')}`;
    case 'servers_changed':
      return serversText(line);
    case 'backup_changed':
      return backupText(line);
    case 'secret_ending':
      return endingText(line);
    case 'sign_in_failed':
      return `sign-in refused: ${FAILED[line.reason]}${line.count === 1 ? '' : `, ${line.count} times since ${line.first}`}`;
    case 'session_closed':
      return `session ${line.why === 'locked' ? 'locked' : 'ended by itself'}`;
    case 'entries_lost':
      return `${line.count} entries could not be recorded before this`;
    default:
      return words(line.event);
  }
}
