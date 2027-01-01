/** What a client may run now, as a list that fits into one answer. */
import type { OfferedScript } from '../core/jobs/client-side.ts';
import { coversScript, coversTarget, type Grant } from '../core/policy/warrant.ts';
import { kindText } from '../core/scripts/header.ts';
import { type TrustedScript, versionOf } from '../core/scripts/trusted.ts';
import { type Place, suits } from '../core/servers/server.ts';

/** In one answer: an agent reads all of it. */
const MOST = 50;
const MOST_CHARACTERS = 64 * 1024;

/** In the order of `scripts`, which is that of their names. Each with the places that have all it needs: it may be open and have none. */
export function offeredScripts(scripts: readonly TrustedScript[], places: readonly Place[], grants: readonly Grant[], after: string | null): { readonly servers: readonly string[]; readonly scripts: readonly OfferedScript[]; readonly next: string | null } {
  const servers = places.filter(({ name }) => grants.some(({ allowance }) => coversTarget(allowance, name))).map(({ name }) => name);
  const offered: OfferedScript[] = [];
  let length = 0;
  for (const script of scripts) {
    if (after !== null && script.header.name <= after) continue;
    const covering = grants.filter(({ allowance }) => coversScript(allowance, script.header));
    if (covering.length === 0) continue;
    const targets = targetsOf(script, places, covering);
    // With a hundred servers each script would name all of them again.
    const one = shown(script, targets.length > 0 && targets.length === servers.length ? 'all' : targets);
    length += JSON.stringify(one).length;
    const last = offered.at(-1);
    if (last !== undefined && (offered.length === MOST || length > MOST_CHARACTERS)) return { servers, scripts: offered, next: last.script };
    offered.push(one);
  }
  return { servers, scripts: offered, next: null };
}

/** Where this script may run now and has all that it needs. `covering`: what opens it. */
const targetsOf = (script: TrustedScript, places: readonly Place[], covering: readonly Grant[]): readonly string[] =>
  places.filter((place) => suits(place, script.header) && covering.some(({ allowance }) => coversTarget(allowance, place.name))).map(({ name }) => name);

/** The same for a name, and nothing for one that is not open. */
export function targetsFor(name: string, scripts: readonly TrustedScript[], places: readonly Place[], grants: readonly Grant[]): readonly string[] {
  const script = scripts.find(({ header }) => header.name === name);
  return script === undefined ? [] : targetsOf(script, places, grants.filter(({ allowance }) => coversScript(allowance, script.header)));
}

function shown(script: TrustedScript, targets: OfferedScript['targets']): OfferedScript {
  const { name, about, changes, login, minutes, secrets, args } = script.header;
  return { script: name, version: versionOf(script), about, changes, login, minutes, secrets, arguments: Object.fromEntries(args.map((argument) => [argument.name, kindText(argument)])), targets };
}
