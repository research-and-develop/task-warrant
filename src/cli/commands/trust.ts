import type { Answers } from '../../core/operator/desk.ts';
import type { FarDesk } from '../../link/index.ts';
import { findScripts, NoScripts } from '../../script-files/index.ts';
import { terminalSafe } from '../../kit/text/index.ts';
import type { CliCommand } from '../command.ts';
import { counted } from '../count-text.ts';
import { dataFolder, dataOption, UsageProblem } from '../options.ts';
import { answerTo, LEFT, QUESTIONS, Stopped, stopped, tooOften, withPerson } from '../person.ts';
import { type Reviewed, reviewed, trustedNow } from '../reviewed.ts';
import { missingText } from '../missing-text.ts';
import { problemText, scriptRows } from '../script-text.ts';
import { mustBeReady, signIn } from '../signing-in.ts';
import type { Terminal } from '../terminal.ts';
import { wrapped } from '../wrapped.ts';

/** The service takes no more with one sign-in, and nobody reads more in one go. */
const MOST = 50;
const MAX_WIDTH = 100;
/** Many terminals keep only a thousand rows, and what went out of sight was not read. */
const PAGE = 400;

/** Public: contracts/v1/scripts.md. First somebody reads, and only then signs in: so there is no hurry. */
export const trust: CliCommand = {
  name: 'trust',
  summary: 'read scripts, or what changed in them, and trust them',
  takes: '<file or folder>...',
  options: dataOption,
  run(call) {
    const { args, options } = call;
    if (args.length === 0) throw new UsageProblem('say which: a script, or a folder with scripts');
    return withPerson('twarrant trust', call, async (session) => {
      const { terminal, summary } = session;
      mustBeReady(summary);
      const data = dataFolder(options);
      const isAnew = trustedNow(data) === null;
      if (isAnew) await answerTo(terminal, 'The list of trusted scripts is DAMAGED, so none is trusted. This begins a new one, with only what you trust now. Enter goes on, Ctrl+C stops: ');
      const accepted = await readAll(terminal, args, data);
      const names = accepted.map(({ script }) => script.header.name).join(', ');
      terminal.say('');
      terminal.say(`Sign in to trust ${names}.`);
      const { desk } = await signIn(session, 'trust');
      const { open_for: openFor, missing } = await handIn(desk, accepted, isAnew);
      return [`Trusted: ${names}. ${openFor.length === 0 ? 'No agent can run that yet: "twarrant unlock" opens it.' : `Open right now for ${openFor.join(', ')}.`}`, ...missingText(call, missing)];
    });
  },
};

/** What somebody has read and accepted, at least one. */
async function readAll(terminal: Terminal, places: readonly string[], data: string | undefined): Promise<readonly Reviewed[]> {
  // A script may lie in two of the places that were named.
  const found = new Map(places.flatMap((place) => foundIn(place)).map((one) => [one.place, one]));
  const { good, wrong } = reviewed([...found.values()], data);
  for (const { place, problems } of wrong) {
    terminal.say(`WRONG  ${place}`);
    for (const problem of problems) terminal.say(`       ${problemText(problem)}`);
  }
  const [open, done] = [good.filter(({ state }) => state !== 'trusted'), good.filter(({ state }) => state === 'trusted')];
  if (done.length > 0) terminal.say(`Trusted and unchanged: ${done.map(({ script }) => script.header.name).join(', ')}.`);
  if (open.length === 0) throw new Stopped(good.length + wrong.length === 0 ? 'there is no script for TaskWarrant. How one begins: twarrant scripts <folder>' : `there is nothing new to trust. ${LEFT}`);
  const accepted: Reviewed[] = [];
  for (const [at, one] of open.entries()) {
    if (accepted.length === MOST) {
      terminal.say(`These are ${MOST}, as many as one sign-in can trust. Run this again for the others.`);
      break;
    }
    if (await isAccepted(terminal, one, `${at + 1} of ${open.length}`)) accepted.push(one);
  }
  if (accepted.length === 0) throw new Stopped(`all were skipped, and ${LEFT}`);
  if (wrong.length > 0) terminal.say(`${counted(wrong.length, 'script')} above can't be trusted as written.`);
  return accepted;
}

function foundIn(place: string): ReturnType<typeof findScripts>['found'] {
  try {
    return findScripts(place).found;
  } catch (error) {
    throw error instanceof NoScripts ? new Stopped(`${place}: ${error.message}`) : error;
  }
}

async function isAccepted(terminal: Terminal, it: Reviewed, which: string): Promise<boolean> {
  const { header } = it.script;
  terminal.say('');
  terminal.say(`--- ${header.name} (${which}) ---`);
  terminal.say('');
  const width = Math.min(terminal.columns || 80, MAX_WIDTH);
  // As the terminal shows them: one long line of the summary can fill a page by itself.
  const rows = scriptRows(it, width).flatMap((row) => wrapped(terminalSafe(row), width));
  for (const [at, row] of rows.entries()) {
    if (at > 0 && at % PAGE === 0 && !(await isYes(terminal, `Enter goes on after ${at} of ${rows.length} rows, s skips this script, Ctrl+C stops: `))) return false;
    terminal.say(row);
  }
  terminal.say('');
  terminal.say('Agents see all that it prints. Only the secrets above are hidden there.');
  return isYes(terminal, 'Enter trusts it, s skips it, Ctrl+C stops: ');
}

/** Enter or `s`, and nothing else counts. */
async function isYes(terminal: Terminal, question: string): Promise<boolean> {
  for (let asked = 0; asked < QUESTIONS; asked++) {
    const typed = (await answerTo(terminal, question)).trim().toLowerCase();
    if (typed === '' || typed === 's') return typed === '';
  }
  throw tooOften();
}

/** All of them, or none. */
async function handIn(desk: FarDesk, accepted: readonly Reviewed[], anew: boolean): Promise<Extract<Answers['trust'], { readonly status: 'done' }>> {
  for (const { script, was } of accepted) {
    const { status } = await desk.ask('script', { was: was?.checksum ?? null, text: script.text, files: script.files, anew });
    if (status !== 'taken') throw WHY[status] === undefined ? stopped(status) : new Stopped(`${script.header.name}: ${WHY[status]}. ${LEFT}`);
  }
  const trusted = await desk.ask('trust', {});
  if (trusted.status !== 'done') throw stopped(trusted.status);
  return trusted;
}

const WHY: Readonly<Record<string, string>> = {
  list_damaged: 'the list of trusted scripts is damaged. Start twarrantd again, and then run this again',
  other_version: 'another version counts than the one that you compared it with. Run this again, and if it stays, start twarrantd again',
  bad_script: 'the service does not take it. Is it of another version? Then start twarrantd again',
  too_many: 'there is no room for more scripts. Take away some with "twarrant untrust"',
};
