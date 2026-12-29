import type { Asked, Offer } from '../../core/operator/desk.ts';
import type { FarDesk } from '../../link/index.ts';
import { isClientName } from '../../local/index.ts';
import type { CliCommand } from '../command.ts';
import { dataOption, durationOption, flag, UsageProblem } from '../options.ts';
import { answerTo, QUESTIONS, signIn, Stopped, stopped, tooOften, withPerson } from '../signing-in.ts';
import type { Terminal } from '../terminal.ts';
import { localTime, minutesText } from '../time-text.ts';

type Who = Asked['offer']['who'];

const EIGHT_HOURS = 8 * 60;
const ALL = '--all';

/** Public: contracts/v1/service.md. */
export const unlock: CliCommand = {
  name: 'unlock',
  summary: 'let agents work: for 8 hours, or --for 30m, 90d, never; without a name those of the last time',
  takes: '[agent...]',
  options: { all: { type: 'boolean' }, for: { type: 'string' }, ...dataOption },
  run(call) {
    const { args, options } = call;
    const isAll = flag(options, 'all');
    if (isAll && args.length > 0) throw new UsageProblem('names or --all, not both');
    if (!args.every(isClientName)) throw new UsageProblem('that is not the name of an agent. "twarrant clients list" shows them');
    const given = durationOption(options, 'for');
    const minutes = given === undefined ? EIGHT_HOURS : given;
    return withPerson('twarrant unlock', call, async (session) => {
      const { desk } = await signIn(session, 'unlock');
      const offer = await choose(session.terminal, desk, isAll ? 'all' : args.length > 0 ? args : 'last', minutes);
      const opened = await desk.ask('open', {});
      if (opened.status !== 'open') throw stopped(opened.status);
      return `open for ${offer.agents.join(', ')}, ${untilText(offer, minutes)}`;
    });
  },
};

/** Shows an offer until somebody presses Enter. That one is opened, and nothing else. */
async function choose(terminal: Terminal, desk: FarDesk, first: Who, minutes: number | null): Promise<Offer> {
  let who = first;
  for (let asked = 0; asked < QUESTIONS; asked++) {
    const offer = await desk.ask('offer', { who, minutes });
    if (offer.status !== 'offer' && offer.status !== 'no_key' && offer.status !== 'too_many_agents') throw stopped(offer.status);
    if (offer.status === 'offer') {
      show(terminal, offer);
      const typed = await answerTo(terminal, questionOf(offer, minutes));
      if (typed.trim() === '' && offer.agents.length > 0) return offer;
      who = namesIn(terminal, typed) ?? who;
      continue;
    }
    terminal.say(offer.status === 'no_key' ? `No key: ${offer.agents.join(', ')}.` : 'That are more agents than one unlock can be for. Name them.');
    // Back to a proposal that works, and that is shown again.
    if (who === 'last') throw stopped(offer.status);
    who = 'last';
  }
  throw tooOften();
}

function show(terminal: Terminal, { agents, added, closed, fresh, more, allows, environment, running }: Offer): void {
  const mark = (name: string) => (added.includes(name) ? `${name} (NEW)` : name);
  if (agents.length + closed.length + fresh.length === 0) throw new Stopped('no agent has a key yet. Give it one: twarrant clients add <name>');
  terminal.say('');
  terminal.say(`Environment ${environment}. Each agent may:`);
  for (const { operation, targets } of allows) terminal.say(`  ${operation} on ${targets.join(', ')}`);
  if (agents.length > 0) terminal.say(`Opens for:    ${agents.map(mark).join(', ')}`);
  if (closed.length > 0) terminal.say(`Stays closed: ${closed.join(', ')}`);
  if (fresh.length > 0) terminal.say(`New, closed:  ${fresh.join(', ')}`);
  if (more > 0) terminal.say(`              and ${more} more`);
  if (running > 0) terminal.say(`This STOPS ${running} running jobs.`);
}

const questionOf = (offer: Offer, minutes: number | null): string =>
  offer.agents.length === 0
    ? 'Which agents? Names, or --all: '
    : `Open for ${offer.agents.length === 1 ? 'this agent' : `these ${offer.agents.length} agents`}, ${untilText(offer, minutes)}? Enter opens it, other names change it, Ctrl+C leaves it: `;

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
