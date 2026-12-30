import { type AuditLine, AuditProblem, type AuditQuestion, findInAudit, readAudit } from '../../audit/index.ts';
import { findAuditFile, findFolder } from '../../local/index.ts';
import { auditText } from '../audit-text.ts';
import type { CliCommand, CommandCall } from '../command.ts';
import { EXIT, type ExitCode } from '../exit-code.ts';
import type { CliIo } from '../io.ts';
import { jsonLine } from '../json-line.ts';
import { dataFolder, dataOption, flag, numberOption, textOption, timeOption, UsageProblem } from '../options.ts';

const FILTERS = { client: { type: 'string' }, unconfirmed: { type: 'boolean' }, since: { type: 'string' }, before: { type: 'string' }, last: { type: 'string' } } as const;

/** Public: contracts/v1/audit.md. Reads the file by itself, so it also works when no service runs. */
export const audit: CliCommand = {
  name: 'audit',
  summary: 'show what agents did and were refused, the newest last',
  takes: '[job or plan]',
  options: { ...FILTERS, json: { type: 'boolean' }, ...dataOption },
  run(call) {
    const { io, options, args } = call;
    const id = idOf(call);
    const question: AuditQuestion = {
      client: textOption(options, 'client'),
      unconfirmed: flag(options, 'unconfirmed'),
      since: timeOption(options, 'since'),
      before: timeOption(options, 'before'),
      last: numberOption(options, 'last', { min: 1, max: 1_000 }) ?? 50,
    };
    const folder = findFolder(dataFolder(options));
    const file = folder === null ? null : findAuditFile(folder);
    try {
      const lines = file === null ? [] : args.length === 0 ? readAudit(file, question) : findInAudit(file, id);
      return print(io, lines, flag(options, 'json'), args.length > 0);
    } catch (error) {
      if (!(error instanceof AuditProblem)) throw error;
      io.err(`twarrant audit: ${error.message}`);
      return EXIT.failed;
    }
  },
};

/** The one argument, or '' when there is none. */
function idOf({ args, options }: CommandCall): string {
  const [id = '', ...more] = args;
  if (more.length > 0) throw new UsageProblem('one job or plan at a time');
  const filter = Object.keys(FILTERS).find((name) => options[name] !== undefined);
  if (args.length > 0 && filter !== undefined) throw new UsageProblem(`--${filter} is for a list, not for one job`);
  return id;
}

function print(io: CliIo, lines: readonly AuditLine[], asJson: boolean, wasNamed: boolean): ExitCode {
  if (lines.length === 0 && wasNamed) {
    // A service that hangs may still read the call, so this is not the last word yet.
    io.err('twarrant audit: this log knows no such job, and none that was started from such a plan so far. That is final once the plan has expired, or after a lock or a restart');
    return EXIT.failed;
  }
  if (lines.length === 0 && !asJson) io.out('nothing recorded');
  for (const line of lines) io.out(asJson ? jsonLine(line) : auditText(line));
  return EXIT.ok;
}
