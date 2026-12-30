/** What the operator should see before opening: an unlock that was somebody else's, and what came since. */
import { AuditProblem } from '../audit/index.ts';
import { findAuditFile, findFolder, LocalProblem } from '../local/index.ts';
import { sinceLastUnlock } from '../notices/index.ts';
import { FACTOR } from './audit-text.ts';
import { counted } from './count-text.ts';
import { dataFolder } from './options.ts';
import type { Terminal } from './terminal.ts';
import { localTime } from './time-text.ts';

/** A log that can't be read holds up no unlock. */
export function sayLastUnlock(terminal: Terminal, options: Readonly<Record<string, unknown>>): void {
  terminal.say('');
  for (const line of linesAbout(options)) terminal.say(line);
}

function linesAbout(options: Readonly<Record<string, unknown>>): readonly string[] {
  try {
    const folder = findFolder(dataFolder(options));
    const file = folder === null ? null : findAuditFile(folder);
    const since = file === null ? null : sinceLastUnlock(file, Date.now());
    if (since === null) return ['Last unlock   none in this audit log'];
    const { unlock: { at, factor }, notices } = since;
    const important = notices.filter((notice) => notice.important).length;
    const what = notices.length === 0 ? 'nothing to look at' : `${counted(notices.length, 'notice')}${important === 0 ? '' : `, ${important} IMPORTANT`}: twarrant notices --since ${at.slice(0, 'yyyy-mm-dd'.length)}`;
    return [`Last unlock   ${localTime(at)}${factor === null ? '' : `, ${FACTOR[factor]}`}`, `Since then    ${what}`];
  } catch (error) {
    if (!(error instanceof AuditProblem || error instanceof LocalProblem)) throw error;
    return ['Last unlock   not known, the audit log can\'t be read: twarrant audit'];
  }
}
