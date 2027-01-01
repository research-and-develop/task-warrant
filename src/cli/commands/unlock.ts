import type { Asked, Offer } from '../../core/operator/desk.ts';
import { SCRIPT_NAME } from '../../core/scripts/header.ts';
import { MAX_SERVERS, SERVER_PATTERN } from '../../core/servers/server.ts';
import type { FarDesk } from '../../link/index.ts';
import { isClientName } from '../../local/index.ts';
import type { CliCommand } from '../command.ts';
import { counted } from '../count-text.ts';
import { dataOption, durationOption, flag, textOption, UsageProblem } from '../options.ts';
import { missingText } from '../missing-text.ts';
import { answerTo, QUESTIONS, Stopped, stopped, tooOften, withPerson } from '../person.ts';
import { signIn } from '../signing-in.ts';
import { sayLastUnlock } from '../last-unlock.ts';
import type { Terminal } from '../terminal.ts';
import { endText } from '../end-text.ts';
import { dayOf, localTime, minutesText } from '../time-text.ts';

type Who = Asked['offer']['who'];
/** What stays the same, whoever it is for. */
type Rest = Omit<Asked['offer'], 'who'>;

const EIGHT_HOURS = 8 * 60;
const ALL = '--all';

/** Public: contracts/v1/service.md. */
export const unlock: CliCommand = {
  name: 'unlock',
  summary: 'let agents work: those named, --all, or those of the last time',
  takes: '[agent...]',
  options: { all: { type: 'boolean' }, for: { type: 'string' }, 'read-only': { type: 'boolean' }, only: { type: 'string' }, on: { type: 'string' }, ...dataOption },
  run(call) {
    const { args, options } = call;
    const isAll = flag(options, 'all');
    if (isAll && args.length > 0) throw new UsageProblem('names or --all, not both');
    if (!args.every(isClientName)) throw new UsageProblem('that is not the name of an agent. "twarrant clients list" shows them');
    const given = durationOption(options, 'for');
    const minutes = given === undefined ? EIGHT_HOURS : given;
    const rest: Rest = { minutes, only: scriptsIn(textOption(options, 'only')), read_only: flag(options, 'read-only'), on: serversIn(textOption(options, 'on')) };
    return withPerson('twarrant unlock', call, async (session) => {
      const { desk } = await signIn(session, 'unlock');
      sayLastUnlock(session.terminal, options);
      const offer = await choose(session.terminal, desk, isAll ? 'all' : args.length > 0 ? args : 'last', rest);
      const opened = await desk.ask('open', {});
      if (opened.status !== 'open') throw stopped(opened.status);
      return [`open for ${offer.agents.join(', ')}, ${untilText(offer, minutes)}`, ...missingText(call, offer.missing)];
    });
  },
};

/** Shows an offer until somebody presses Enter. That one is opened, and nothing else. */
async function choose(terminal: Terminal, desk: FarDesk, first: Who, rest: Rest): Promise<Offer> {
  let who = first;
  for (let asked = 0; asked < QUESTIONS; asked++) {
    const offer = await desk.ask('offer', { who, ...rest });
    if (offer.status === 'not_trusted') throw new Stopped(`not trusted: ${offer.names.join(', ')}. "twarrant scripts" lists those that are. Nothing was opened`);
    if (offer.status === 'no_server') throw new Stopped(`no server fits ${offer.names.join(', ')}. "twarrant servers" lists them while it is open. Nothing was opened`);
    if (offer.status !== 'offer' && offer.status !== 'no_key' && offer.status !== 'too_many_agents') throw stopped(offer.status);
    if (offer.status === 'offer') {
      show(terminal, offer, rest.minutes);
      const typed = await answerTo(terminal, questionOf(offer));
      if (typed.trim() === '' && offer.agents.length > 0) return offer;
      who = namesIn(terminal, typed) ?? who;
      continue;
    }
    terminal.say(offer.status === 'no_key' ? `No key: ${offer.agents.join(', ')}.` : 'These are more agents than one unlock can be for. Name them.');
    // Back to a proposal that works, and that is shown again.
    if (who === 'last') throw stopped(offer.status);
    who = 'last';
  }
  throw tooOften();
}

function show(terminal: Terminal, offer: Offer, minutes: number | null): void {
  const { agents, added, closed, fresh, more, running } = offer;
  const mark = (name: string) => (added.includes(name) ? `${name} (NEW)` : name);
  if (agents.length + closed.length + fresh.length === 0) throw new Stopped('no agent has a key yet. Give it one: twarrant clients add <name>');
  const row = (label: string, text: string) => {
    terminal.say(`${label.padEnd(14)}${text}`);
  };
  terminal.say('');
  row('Servers', serversText(offer));
  row('Scripts', scriptsText(offer));
  if (offer.is_damaged) row('DAMAGED', 'trusted scripts that can\'t be read stay closed: twarrant scripts');
  if (offer.scripts > 0) row('Can change', changingText(offer));
  if (offer.missing.length > 0) row('Missing', `${offer.missing.join(', ')}. No server has that, so scripts that want it can't run`);
  if (agents.length > 0) row('Opens for', agents.map(mark).join(', '));
  if (closed.length > 0) row('Stays closed', closed.join(', '));
  if (fresh.length > 0) row('New, closed', fresh.join(', '));
  if (more > 0) row('', `and ${more} more`);
  if (agents.length > 0) row('Open', untilText(offer, minutes));
  for (const text of endingTexts(offer)) row('SECRET ENDS', text);
  if (offer.without_end > 0) row('No end said', `for ${counted(offer.without_end, 'secret')}: twarrant secrets ends <NAME> <end> <server>`);
  if (offer.no_backup) row('NO BACKUP', 'of your servers and secrets: twarrant backup on <folder>');
  if (running > 0) row('STOPS', counted(running, 'job'));
  terminal.say('');
}

function serversText({ targets, more_targets: more, closed_targets: closed }: Offer): string {
  if (closed !== null) return `only ${targets.join(', ')}. ${closed === 0 ? 'One' : `${counted(closed, 'other')}, and one`} that you add later: closed`;
  if (targets.length === 0) return 'NONE YET, so nothing can run: twarrant servers add';
  return `all: ${targets.join(', ')}${more > 0 ? `, and ${more} more` : ''}`;
}

function scriptsText({ scripts, only, read_only: isReadOnly, held }: Offer): string {
  const closed = held === 0 ? '' : `. ${counted(held, 'script')} that can change something: closed`;
  if (only !== null) return `only ${only.join(', ') || 'none'}${closed}`;
  if (scripts + held === 0) return 'none yet. Those that you trust later count too';
  return `${isReadOnly ? `${scripts} that only read` : `all ${scripts}`}, and those that you trust later${closed}`;
}

/** They run without another question, so they are named. */
const changingText = ({ changing, more_changing: more }: Offer): string =>
  changing.length === 0 ? 'nothing, they say' : `${changing.join(', ')}${more > 0 ? `, and ${more} more` : ''}`;

/** Null: all. */
function scriptsIn(given: string | undefined): readonly string[] | null {
  if (given === undefined) return null;
  const names = given.split(/[\s,]+/).filter((name) => name !== '');
  if (names.length === 0 || !names.every((name) => SCRIPT_NAME.test(name))) throw new UsageProblem('--only takes the names of scripts, such as disk-report,hello-world');
  return names;
}

/** Null: all. */
function serversIn(given: string | undefined): readonly string[] | null {
  if (given === undefined) return null;
  const names = [...new Set(given.split(/[\s,]+/).filter((name) => name !== ''))];
  if (names.length === 0 || names.length > MAX_SERVERS || !names.every((name) => SERVER_PATTERN.test(name))) throw new UsageProblem('--on takes the names of servers, where * stands for any characters, such as web-01,\'db-*\'');
  return names;
}

function endingTexts({ ending, more_ending: more }: Offer): readonly string[] {
  const today = dayOf(Date.now());
  return [...ending.map(({ secret, ends, servers, more_servers: others }) => `${secret} ${endText(ends, today)}, on ${servers.join(', ')}${others > 0 ? ` and ${others} more: twarrant servers` : ''}`), ...(more > 0 ? [`and ${more} more`] : [])];
}

const questionOf = ({ agents }: Offer): string =>
  agents.length === 0 ? 'Which agents? Names, or --all: ' : 'Enter opens it, other names change it, Ctrl+C leaves it: ';

const untilText = ({ until }: Offer, minutes: number | null): string =>
  minutes === null ? 'WITHOUT AN END' : `until ${localTime(until)} (${minutesText(minutes)})`;

/** Null when it isn't a list of names. */
function namesIn(terminal: Terminal, typed: string): Who | null {
  const names = typed.split(/[\s,]+/).filter((name) => name !== '');
  if (names.length === 1 && names[0] === ALL) return 'all';
  if (names.length > 0 && names.length <= 100 && names.every(isClientName)) return names;
  terminal.say(names.length === 0 ? 'Name at least one.' : 'These are not names of agents.');
  return null;
}
