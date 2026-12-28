import { addKey, createFolder, findFolder, identityOf, isClientName, listClients, removeKey } from '../../local/index.ts';
import type { CliCommand } from '../command.ts';
import { EXIT, type ExitCode } from '../exit-code.ts';
import type { CliIo } from '../io.ts';
import { dataFolder, dataOption } from '../options.ts';

type Action = (name: string, data: string | undefined, io: CliIo) => ExitCode;

const add: Action = (name, data, io) => {
  if (!addKey(createFolder(data), identityOf(name))) {
    io.err(`twarrant clients: ${name} already has a key. To replace it, remove it first`);
    return EXIT.failed;
  }
  io.out(`${name} has a key now. Its MCP server is: twarrant mcp --client ${name}`);
  io.out('If twarrantd is running, start it again: the demo serves only agents that had a key when it started.');
  return EXIT.ok;
};

const remove: Action = (name, data, io) => {
  const folder = findFolder(data);
  if (folder === null || !removeKey(folder, identityOf(name))) {
    io.err(`twarrant clients: ${name} has no key`);
    return EXIT.failed;
  }
  io.out(`${name} has no key any more, and none of its calls is accepted. Jobs that run go on to their own end; "twarrant lock" stops them.`);
  return EXIT.ok;
};

/** Public: contracts/v1/service.md. Works on the folder alone, so it needs no service. */
export const clients: CliCommand = {
  name: 'clients',
  summary: 'give an agent a key, take it away, or list who has one',
  takes: '<add|remove|list> [name]',
  options: dataOption,
  run({ io, options, args }) {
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
    return act(name, data, io);
  },
};
