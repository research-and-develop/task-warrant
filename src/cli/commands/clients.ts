import { addKey, createFolder, findFolder, identityOf, isClientName, listClients, removeKey } from '../../local/index.ts';
import type { CliCommand, CommandCall } from '../command.ts';
import { EXIT, type ExitCode } from '../exit-code.ts';
import { dataFolder, dataOption } from '../options.ts';
import { ownCommand, serverCommand } from '../own-command.ts';

type Action = (name: string, data: string | undefined, call: CommandCall) => ExitCode;

/** What each of them calls our server. */
const SERVER = 'taskwarrant-demo';

/** How an agent is told where TaskWarrant is. `for` are the names that can only mean this one. */
const AGENTS = [
  { title: 'Claude Code', for: ['claude', 'claude-code'], add: `claude mcp add --scope user ${SERVER} -- ` },
  { title: 'Codex', for: ['codex'], add: `codex mcp add ${SERVER} -- ` },
  { title: 'Any other agent, as an MCP server over stdio', for: [], add: '' },
] as const satisfies readonly { readonly title: string; readonly for: readonly string[]; readonly add: string }[];

const add: Action = (name, data, call) => {
  const { io } = call;
  if (!addKey(createFolder(data), identityOf(name))) {
    io.err(`twarrant clients: ${name} already has a key. To replace it, remove it first`);
    return EXIT.failed;
  }
  const known = AGENTS.filter((agent) => agent.for.some((one) => one === name));
  const lines = [`${name} has a key now. Two steps are left.`, '', '1. Connect it, once. Then start a new session of it:', ''];
  for (const { title, add: adds } of known.length > 0 ? known : AGENTS) {
    if (known.length === 0) lines.push(`   ${title}:`);
    lines.push(`   ${adds}${serverCommand(call, name)}`, '');
  }
  lines.push('2. Let it work. Until then it can do nothing:', '', `   ${ownCommand(call, `unlock ${name}`)}`, '');
  for (const line of lines) io.out(line);
  return EXIT.ok;
};

const remove: Action = (name, data, { io }) => {
  const folder = findFolder(data);
  if (folder === null || !removeKey(folder, identityOf(name))) {
    io.err(`twarrant clients: ${name} has no key`);
    return EXIT.failed;
  }
  io.out(`${name} has no key any more, and none of its calls is accepted.`);
  io.out('Jobs that run go on to their own end. "twarrant lock" stops them.');
  return EXIT.ok;
};

/** Public: contracts/v1/service.md. Works on the folder alone, so it needs no service. */
export const clients: CliCommand = {
  name: 'clients',
  summary: 'give an agent a key, take it away, or list who has one',
  takes: '<add|remove|list> [name]',
  options: dataOption,
  run(call) {
    const { io, options, args } = call;
    const data = dataFolder(options);
    const [action, name, ...more] = args;
    if (action === 'list' && name === undefined) {
      const folder = findFolder(data);
      for (const client of folder === null ? [] : listClients(folder)) io.out(client);
      return EXIT.ok;
    }
    const act = action === 'add' ? add : action === 'remove' ? remove : null;
    if (act === null || name === undefined || more.length > 0) {
      io.err('twarrant clients: say what to do: add <name>, remove <name> or list');
      return EXIT.usage;
    }
    if (!isClientName(name)) {
      io.err('twarrant clients: a name is 1 to 32 of the characters a-z, 0-9 and "-", and does not start with "-"');
      return EXIT.usage;
    }
    return act(name, data, call);
  },
};
