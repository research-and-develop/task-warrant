/** What an unlock would open: for whom, and which scripts. Nothing here opens anything. */
import type { Asked, Offer } from '../core/operator/desk.ts';
import { coversChange, coversName, coversScript, type Warrant } from '../core/policy/warrant.ts';
import type { TrustedScript } from '../core/scripts/trusted.ts';
import type { Choice } from '../demo/index.ts';

/** Of each kind that is cut short. */
const SHOWN = 20;

/** Who gets something, and who doesn't. Those that stay closed are cut short, those that open never are. */
export function shownAgents(agents: readonly string[], all: readonly string[], known: readonly string[]): Pick<Offer, 'agents' | 'added' | 'closed' | 'fresh' | 'more'> {
  const isKnown = (name: string) => known.includes(name);
  const rest = all.filter((name) => !agents.includes(name));
  const [closed, fresh] = [rest.filter(isKnown).slice(0, SHOWN), rest.filter((name) => !isKnown(name)).slice(0, SHOWN)];
  return { agents, added: agents.filter((name) => !isKnown(name)), closed, fresh, more: rest.length - closed.length - fresh.length };
}

export const choiceOf = ({ only, read_only: readOnly }: Pick<Asked['offer'], 'only' | 'read_only'>): Choice => ({ scripts: only === null ? 'all' : [...new Set(only)], mayChange: !readOnly });

/** Names that no trusted script has. They would open nothing, and whoever wrote them thinks otherwise. */
export const notTrusted = ({ scripts }: Choice, trusted: readonly TrustedScript[]): readonly string[] =>
  scripts === 'all' ? [] : scripts.filter((name) => !trusted.some(({ header }) => header.name === name));

export function shownScripts(choice: Choice, targets: readonly string[], trusted: readonly TrustedScript[]): Pick<Offer, 'targets' | 'only' | 'read_only' | 'scripts' | 'changing' | 'more_changing' | 'held'> {
  const allowance = { ...choice, targets };
  const named = trusted.filter(({ header }) => coversName(allowance, header.name));
  const open = named.filter(({ header }) => coversChange(allowance, header));
  const changing = open.filter(({ header }) => header.changes !== null).map(({ header }) => header.name);
  return {
    targets,
    only: choice.scripts === 'all' ? null : open.map(({ header }) => header.name),
    read_only: !choice.mayChange,
    scripts: open.length,
    changing: changing.slice(0, SHOWN),
    more_changing: Math.max(0, changing.length - SHOWN),
    held: named.length - open.length,
  };
}

/** The agents that can run one of these scripts right now. */
export function openFor(warrants: readonly Warrant[], trusted: readonly TrustedScript[], names: readonly string[]): readonly string[] {
  const these = trusted.filter(({ header }) => names.includes(header.name));
  return [...new Set(warrants.filter(({ allows }) => allows.some((allowance) => these.some(({ header }) => coversScript(allowance, header)))).map(({ client }) => client))];
}
