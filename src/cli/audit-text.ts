/** One line of the audit log, for a person. For a program there is `--json`. */
import type { AuditLine } from '../audit/index.ts';

type Kind<K extends AuditLine['kind']> = Extract<AuditLine, { readonly kind: K }>;

const words = (text: string): string => text.replaceAll('_', ' ');

export function auditText(line: AuditLine): string {
  switch (line.kind) {
    case 'job':
      return `${line.started}  ${line.client}  ${line.operation} on ${line.target}: ${outcome(line)}  job ${line.job_id}`;
    case 'refusal':
      return `${line.last}  ${line.client}  ${refusal(line)}`;
    case 'event':
      return `${line.at}  ${event(line)}`;
  }
}

function outcome({ status, problem, started, ended, returned }: Kind<'job'>): string {
  if (ended === null) return 'no end recorded: it is running, or nobody knows what became of it';
  const took = `${((Date.parse(ended) - Date.parse(started)) / 1_000).toFixed(1)} s`;
  const why = problem === null ? '' : ` (${words(problem)})`;
  return `${status}${why} after ${took}${returned === null ? '; the target did NOT confirm that it stopped' : ''}`;
}

function refusal({ call, reason, operation, target, count, first }: Kind<'refusal'>): string {
  const about = operation === null ? '' : `, ${operation} on ${target ?? '?'}`;
  return `refused ${call}: ${words(reason)}${about}${count === 1 ? '' : `, ${count} times since ${first}`}`;
}

function event(line: Kind<'event'>): string {
  switch (line.event) {
    case 'session_opened':
      return `session opened, ${line.until === 'never' ? 'without an end' : `until ${line.until}`}, warrants: ${line.warrants.join(', ') || 'none'}`;
    case 'session_closed':
      return `session ${line.why === 'locked' ? 'locked' : 'ended by itself'}`;
    case 'entries_lost':
      return `${line.count} entries could not be recorded before this`;
    default:
      return words(line.event);
  }
}
