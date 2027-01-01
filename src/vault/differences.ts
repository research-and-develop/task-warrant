/** What another content of the vault would change. For a person who has to decide, so by name only. */
import type { Differences, ServerChange } from '../core/backup/asked.ts';
import type { VaultContent, VaultServer } from './content.ts';

/** More than anybody reads. Those without a loss are left out first. */
const SHOWN = 50;

export function differencesOf(now: VaultContent, then: VaultContent): Differences {
  const [here, there] = [new Map(now.map((server) => [server.name, server])), new Map(then.map((server) => [server.name, server]))];
  const both = now.flatMap((server) => { const other = there.get(server.name); return other === undefined ? [] : [changeOf(server, other)]; });
  const changes = both.filter(({ login, key, other, brings, loses }) => login || key || other.length + brings.length + loses.length > 0);
  const inOrder = [...changes.filter(({ loses }) => loses.length > 0), ...changes.filter(({ loses }) => loses.length === 0)];
  return {
    brings: then.filter(({ name }) => !here.has(name)).map(({ name }) => name),
    loses: now.filter(({ name }) => !there.has(name)).map(({ name }) => name),
    changes: inOrder.slice(0, SHOWN),
    more_changes: Math.max(0, inOrder.length - SHOWN),
    more_losing: inOrder.slice(SHOWN).filter(({ loses }) => loses.length > 0).length,
    same: both.length - changes.length,
  };
}

function changeOf(now: VaultServer, then: VaultServer): ServerChange {
  const [mine, other] = [Object.entries(now.secrets), Object.entries(then.secrets)];
  return {
    name: now.name,
    login: JSON.stringify(now.login?.to) !== JSON.stringify(then.login?.to),
    key: now.login?.key.private !== then.login?.key.private,
    other: mine.filter(([name, { value, ends }]) => other.some(([same, one]) => same === name && (one.value !== value || one.ends !== ends))).map(([name]) => name).sort(),
    brings: other.filter(([name]) => !Object.hasOwn(now.secrets, name)).map(([name]) => name).sort(),
    loses: mine.filter(([name]) => !Object.hasOwn(then.secrets, name)).map(([name]) => name).sort(),
  };
}
