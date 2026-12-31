import type { Header } from '../../core/scripts/header.ts';
import { findScripts, NoScripts } from '../../script-files/index.ts';
import type { CliCommand, CommandCall } from '../command.ts';
import { counted } from '../count-text.ts';
import { EXIT, type ExitCode } from '../exit-code.ts';
import { jsonLine } from '../json-line.ts';
import { dataFolder, dataOption, flag, UsageProblem } from '../options.ts';
import { ownCommand } from '../own-command.ts';
import { reviewed, trustedNow } from '../reviewed.ts';
import { beginningOf, problemText } from '../script-text.ts';
import { localTime } from '../time-text.ts';

/** Public: contracts/v1/scripts.md. Works on the folders alone, so an agent can use it to see what is wrong with its script. */
export const scripts: CliCommand = {
  name: 'scripts',
  summary: 'show the trusted scripts, or how those in a folder stand',
  takes: '[file or folder]',
  options: { json: { type: 'boolean' }, ...dataOption },
  run(call) {
    const { args, options } = call;
    const [place, ...more] = args;
    if (more.length > 0) throw new UsageProblem('at most one file or folder');
    return place === undefined ? showTrusted(call, dataFolder(options)) : showThose(call, place, dataFolder(options));
  },
};

const DAMAGED = 'twarrant scripts: the list of trusted scripts is damaged, so none is trusted. Trust them again: twarrant trust <folder>';

function showTrusted({ io, options }: CommandCall, data: string | undefined): ExitCode {
  const all = trustedNow(data);
  if (all === null) {
    io.err(DAMAGED);
    return EXIT.failed;
  }
  const isJson = flag(options, 'json');
  if (all.length === 0 && !isJson) io.out('no script is trusted yet. Show TaskWarrant where yours are: twarrant trust <file or folder>');
  const width = Math.max(0, ...all.map(({ entry }) => entry.name.length));
  for (const { entry: { name, checksum, since }, script } of all) {
    const trusted = new Date(since).toISOString();
    if (isJson) io.out(jsonLine({ name, state: script === null ? 'unreadable' : 'trusted', checksum, trusted, ...(script === null ? {} : said(script.header)) }));
    else io.out(`${name.padEnd(width)}  ${localTime(trusted)}  ${script === null ? 'UNREADABLE: trust it again' : `${script.header.changes === null ? 'reads  ' : 'CHANGES'}  ${script.header.about}`}`);
  }
  return EXIT.ok;
}

const STATE = { new: 'NEW', changed: 'CHANGED', trusted: 'trusted', unreadable: 'UNREADABLE' } as const;

function showThose({ io, options, script }: CommandCall, given: string, data: string | undefined): ExitCode {
  const isJson = flag(options, 'json');
  const search = searched(given);
  if (typeof search === 'string') {
    io.err(`twarrant scripts: ${search}`);
    return EXIT.failed;
  }
  const { good, wrong, isListDamaged } = reviewed(search.found, data);
  const width = Math.max(0, ...good.map(({ script }) => script.header.name.length));
  const row = (state: string, name: string, place: string): string => `${state.padEnd(10)}  ${name.padEnd(width)}  ${place}`;
  for (const { state, script: { header }, checksum, place } of good) {
    io.out(isJson ? jsonLine({ name: header.name, state, checksum, place, ...said(header) }) : row(STATE[state], header.name, place));
  }
  for (const { place, problems } of wrong) {
    if (isJson) io.out(jsonLine({ state: 'wrong', place, problems }));
    else for (const line of [row('WRONG', '', place), ...problems.map((problem) => `            ${problemText(problem)}`)]) io.out(line);
  }
  if (!isJson) {
    if (search.silent.length > 0) io.out(`${counted(search.silent.length, 'other program')} in there without a line "twarrant: <name>"`);
    if (good.length + wrong.length === 0) io.out('no script for TaskWarrant');
    if (good.length === 0) for (const line of ['', ...beginningOf(wrong[0]?.place)]) io.out(line);
    if (good.length === 0 || wrong.length > 0) for (const line of ['', `How to write one: ${ownCommand({ script, options: {} }, 'help scripts')}`]) io.out(line);
  }
  if (isListDamaged) io.err(DAMAGED);
  return wrong.length > 0 || isListDamaged ? EXIT.failed : EXIT.ok;
}

/** Or why that can't be searched. */
function searched(given: string): ReturnType<typeof findScripts> | string {
  try {
    return findScripts(given);
  } catch (error) {
    if (error instanceof NoScripts) return error.message;
    throw error;
  }
}

const said = ({ language, about, changes, login, minutes, secrets, args, files }: Header): object => ({ language, about, changes, login, minutes, secrets, arguments: args, files });
