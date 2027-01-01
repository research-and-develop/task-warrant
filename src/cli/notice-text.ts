/** One notice, for a person, in the time of this computer. For a program there is `--json`. */
import type { Notice } from '../notices/index.ts';
import { backupText, CHANGED, endingText, FACTOR, FAILED, SCRIPTS, serversText, words } from './audit-text.ts';
import { counted } from './count-text.ts';
import { localMoment, localTime } from './time-text.ts';

/** The mark has a column of its own, so that the eye finds what matters. */
export const noticeText = (notice: Notice): string => `${localMoment(notice.at)} ${notice.important ? '!' : ' '}  ${about(notice)}`;

const times = ({ count, first }: { readonly count: number; readonly first: string }): string => (count === 1 ? '' : ` ${count} times since ${localTime(first)}`);

function about(notice: Notice): string {
  switch (notice.kind) {
    case 'session_opened':
      return `opened for ${notice.agents?.join(', ') ?? 'agents'} ${notice.until === 'never' ? 'WITHOUT AN END' : `until ${localTime(notice.until)}`}${notice.factor === null ? '' : `, ${FACTOR[notice.factor]}`}`;
    case 'session_closed':
      return notice.why === 'locked' ? 'locked' : 'the session ended, agents wait';
    case 'sign_in_changed':
      return `${CHANGED[notice.what] ?? `sign-in changed: ${words(notice.what)}`}. If that was not you: twarrant lock. Then stop twarrantd, delete its file "sign-in" and set up anew`;
    case 'scripts_changed':
      return `scripts ${SCRIPTS[notice.what]}: ${notice.scripts.join(', ')}${notice.what === 'trusted' ? '. If that was not you: twarrant lock, then twarrant password' : ''}`;
    case 'servers_changed':
      return `${serversText(notice)}. If that was not you: twarrant lock, then twarrant password`;
    case 'backup_changed':
      return `${backupText(notice)}. If that was not you: twarrant lock, then twarrant password`;
    case 'secret_ending':
      return `${endingText(notice)}. Once it is changed there: twarrant secrets set ${notice.secret} <server>`;
    case 'sign_in_failed':
      return `${FAILED[notice.reason]}${times(notice)}${notice.important ? '. If that was not you: twarrant password' : ''}`;
    case 'service_killed':
      return 'the service started again after it was killed, or this computer went down';
    case 'entries_lost':
      return `${notice.count} of what happened could not be recorded. Is the disk full?`;
    case 'log_full':
      return `${notice.client} gets no more jobs, its share of the audit log is full: twarrant audit --client ${notice.client}`;
    case 'refused':
      return `${notice.client} was refused${times(notice)}: ${notice.reasons.map(words).join(', ')}`;
    case 'refused_by_many':
      return `${notice.clients} more agents were refused${times(notice)}: twarrant audit`;
    case 'unconfirmed':
      return `${counted(notice.count, 'job')} of ${notice.client} ended, but the target did NOT confirm that it stopped: twarrant audit --unconfirmed`;
    case 'log_missing':
      return 'the audit log is gone';
    case 'log_unreadable':
      return 'the audit log can\'t be read. This says why: twarrant audit';
    case 'log_replaced':
      return 'another audit log lies in the place of the one before';
  }
}
