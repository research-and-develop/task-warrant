/** What an unlock would open: for whom, and which scripts. Nothing here opens anything. */
import { type Answers, type Asked, MAX_AGENTS, type Offer, type SignedIn } from '../core/operator/desk.ts';
import type { End } from '../core/policy/end.ts';
import { type Choice, coversChange, coversName, coversScript, coversTarget, type Warrant } from '../core/policy/warrant.ts';
import type { TrustedScript } from '../core/scripts/trusted.ts';
import { endingIn, isSoon } from '../core/servers/ends.ts';
import { fitsPattern, type Place, type ServerFacts } from '../core/servers/server.ts';
import { trustedIn } from '../scripts/index.ts';
import type { Environment } from '../environment/index.ts';
import type { SignIn } from '../sign-in/index.ts';
import { factsOf, placesIn } from '../vault/index.ts';
import type { DeskParts } from './desk.ts';
import { dayOf } from '../cli/time-text.ts';

/** Of each kind that is cut short. */
const SHOWN = 20;
const MINUTE = 60_000;

/** What opens when somebody accepts it. */
export interface Offered {
  readonly agents: readonly string[];
  readonly end: End;
  readonly choice: Choice;
}

/** What an unlock or a change takes back. */
export function workIn({ operator }: Environment): Pick<SignedIn, 'session' | 'running'> {
  const { session, jobs, waiting } = operator.view();
  return { session: session.state, running: jobs.filter(({ status }) => status === 'running' || status === 'cancelling').length + waiting };
}

type Before = NonNullable<ReturnType<SignIn['contentFor']>>;

/** `offered` null: there is nothing to accept. */
export function offerFor({ who, minutes, on, ...which }: Asked['offer'], before: Before, { environment, keys, scripts, keeper }: DeskParts, running: number): { readonly answer: Answers['offer']; readonly offered: Offered | null } {
  const no = (answer: Answers['offer']) => ({ answer, offered: null });
  const all = keys();
  const wanted = who === 'all' ? all : who === 'last' ? all.filter((name) => before.agents.includes(name)) : [...new Set(who)];
  const without = wanted.filter((name) => !all.includes(name));
  if (without.length > 0) return no({ status: 'no_key', agents: without });
  if (wanted.length > MAX_AGENTS) return no({ status: 'too_many_agents' });
  const trusted = environment.scripts();
  const unknown = notTrusted(scriptsOf(which), trusted);
  if (unknown.length > 0) return no({ status: 'not_trusted', names: unknown });
  // Read now, although it opens only later: nobody should accept something that can't be opened.
  const book = keeper.read(before.vault);
  if (typeof book === 'string') return no({ status: book });
  const { servers } = book;
  const places = [...environment.places().filter(({ name }) => !servers.some((server) => server.name === name)), ...placesIn(servers)];
  const choice: Choice = { ...scriptsOf(which), targets: on === null ? 'all' : places.map(({ name }) => name).filter((name) => on.some((pattern) => fitsPattern(name, pattern))) };
  const fitsNone = (on ?? []).filter((pattern) => !places.some(({ name }) => fitsPattern(name, pattern)));
  if (fitsNone.length > 0) return no({ status: 'no_server', names: fitsNone });
  const end: End = minutes === null ? 'never' : environment.operator.now() + minutes * MINUTE;
  const answer: Offer = {
    status: 'offer',
    ...shownAgents(wanted, all, before.known),
    ...shownServers(choice, places),
    ...shownScripts(choice, places, trusted),
    ...shownEnds(servers.map(factsOf), dayOf(environment.operator.now())),
    no_backup: servers.length > 0 && book.backup === null,
    is_damaged: before.scripts !== null && trustedIn(scripts, before.scripts)?.length !== trusted.length,
    environment: environment.name,
    until: end === 'never' ? end : new Date(end).toISOString(),
    running,
  };
  return { answer, offered: wanted.length > 0 ? { agents: wanted, end, choice } : null };
}

/** Who gets something, and who doesn't. Those that stay closed are cut short, those that open never are. */
export function shownAgents(agents: readonly string[], all: readonly string[], known: readonly string[]): Pick<Offer, 'agents' | 'added' | 'closed' | 'fresh' | 'more'> {
  const isKnown = (name: string) => known.includes(name);
  const rest = all.filter((name) => !agents.includes(name));
  const [closed, fresh] = [rest.filter(isKnown).slice(0, SHOWN), rest.filter((name) => !isKnown(name)).slice(0, SHOWN)];
  return { agents, added: agents.filter((name) => !isKnown(name)), closed, fresh, more: rest.length - closed.length - fresh.length };
}

export const scriptsOf = ({ only, read_only: readOnly }: Pick<Asked['offer'], 'only' | 'read_only'>): Pick<Choice, 'scripts' | 'mayChange'> => ({ scripts: only === null ? 'all' : [...new Set(only)], mayChange: !readOnly });

/** Names that no trusted script has. They would open nothing, and whoever wrote them thinks otherwise. */
export const notTrusted = ({ scripts }: Pick<Choice, 'scripts'>, trusted: readonly TrustedScript[]): readonly string[] =>
  scripts === 'all' ? [] : scripts.filter((name) => !trusted.some(({ header }) => header.name === name));

/** Those that somebody chose are never cut short: nothing opens that is not shown. */
export function shownServers({ targets }: Choice, places: readonly Place[]): Pick<Offer, 'targets' | 'more_targets' | 'closed_targets'> {
  const names = places.map(({ name }) => name);
  return targets === 'all' ? { targets: names.slice(0, SHOWN), more_targets: Math.max(0, names.length - SHOWN), closed_targets: null } : { targets, more_targets: 0, closed_targets: names.length - targets.length };
}

/** Of all servers, also those that stay closed: a secret ends there too. */
export function shownEnds(servers: readonly ServerFacts[], today: string): Pick<Offer, 'ending' | 'more_ending' | 'without_end'> {
  const ending = endingIn(servers, isSoon(today));
  const named = ending.slice(0, SHOWN).map((one) => ({ ...one, servers: one.servers.slice(0, SHOWN), more_servers: Math.max(0, one.servers.length - SHOWN) }));
  return { ending: named, more_ending: ending.length - named.length, without_end: servers.flatMap(({ ends }) => Object.values(ends)).filter((ends) => ends === null).length };
}

export function shownScripts(choice: Choice, places: readonly Place[], trusted: readonly TrustedScript[]): Pick<Offer, 'missing' | 'only' | 'read_only' | 'scripts' | 'changing' | 'more_changing' | 'held'> {
  const named = trusted.filter(({ header }) => coversName(choice, header.name));
  const open = named.filter(({ header }) => coversChange(choice, header));
  const changing = open.filter(({ header }) => header.changes !== null).map(({ header }) => header.name);
  return {
    missing: missingIn(open, places.filter(({ name }) => coversTarget(choice, name))),
    only: choice.scripts === 'all' ? null : open.map(({ header }) => header.name),
    read_only: !choice.mayChange,
    scripts: open.length,
    changing: changing.slice(0, SHOWN),
    more_changing: Math.max(0, changing.length - SHOWN),
    held: named.length - open.length,
  };
}

/** Wanted by a script that opens, and set nowhere. That one server lacks a secret means little: not every script is for every server. */
export function missingIn(open: readonly Pick<TrustedScript, 'header'>[], places: readonly Place[]): readonly string[] {
  const wanted = new Set(open.flatMap(({ header }) => header.secrets));
  return places.length === 0 ? [] : [...wanted].filter((name) => !places.some(({ secrets }) => secrets === 'all' || secrets.includes(name))).sort().slice(0, SHOWN);
}

/** The agents that can run one of these scripts right now. */
export function openFor(warrants: readonly Warrant[], trusted: readonly TrustedScript[], names: readonly string[]): readonly string[] {
  const these = trusted.filter(({ header }) => names.includes(header.name));
  return [...new Set(warrants.filter(({ allows }) => allows.some((allowance) => these.some(({ header }) => coversScript(allowance, header)))).map(({ client }) => client))];
}
