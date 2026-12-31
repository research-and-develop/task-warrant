/** What a client may run now, as a list that fits into one answer. */
import type { OfferedScript } from '../core/jobs/client-side.ts';
import { coversScript, type Grant } from '../core/policy/warrant.ts';
import { kindText } from '../core/scripts/header.ts';
import { type TrustedScript, versionOf } from '../core/scripts/trusted.ts';

/** In one answer: an agent reads all of it. */
const MOST = 50;
const MOST_CHARACTERS = 64 * 1024;

/** In the order of `scripts`, which is that of their names. */
export function offeredScripts(scripts: readonly TrustedScript[], grants: readonly Grant[], after: string | null): { readonly scripts: readonly OfferedScript[]; readonly next: string | null } {
  const offered: OfferedScript[] = [];
  let length = 0;
  for (const script of scripts) {
    if (after !== null && script.header.name <= after) continue;
    const targets = [...new Set(grants.flatMap(({ allowance }) => (coversScript(allowance, script.header) ? allowance.targets : [])))];
    if (targets.length === 0) continue;
    const one = shown(script, targets);
    length += JSON.stringify(one).length;
    const last = offered.at(-1);
    if (last !== undefined && (offered.length === MOST || length > MOST_CHARACTERS)) return { scripts: offered, next: last.script };
    offered.push(one);
  }
  return { scripts: offered, next: null };
}

function shown(script: TrustedScript, targets: readonly string[]): OfferedScript {
  const { name, about, changes, login, minutes, secrets, args } = script.header;
  return { script: name, version: versionOf(script), about, changes, login, minutes, secrets, arguments: Object.fromEntries(args.map((argument) => [argument.name, kindText(argument)])), targets };
}
