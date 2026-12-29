/** The log can't be used. Its text is ours and safe to show. */
export class AuditProblem extends Error {}

const BUSY = [5, 6];
const DAMAGED = [11, 26];

const codeOf = (error: unknown): number | null => (error instanceof Error && 'errcode' in error && typeof error.errcode === 'number' ? error.errcode & 0xff : null);

/** Busy is never called damaged: somebody could move a good log away. */
export function asProblem(error: unknown): unknown {
  const code = codeOf(error);
  if (code === null) return error;
  if (BUSY.includes(code)) return new AuditProblem('another program is using the log. Try again');
  if (DAMAGED.includes(code)) return new AuditProblem(`the log is damaged. ${MOVE_IT}`);
  return new AuditProblem(`the log can't be read or written (SQLite code ${code}). Is the disk full, or the file closed to you?`);
}

export const MOVE_IT = 'To begin a new one, stop twarrantd and move the folder "audit" into another folder; "twarrant audit --data <that folder>" still reads what can be read there';
