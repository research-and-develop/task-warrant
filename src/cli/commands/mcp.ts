import { waitingSide } from '../../core/jobs/waiting.ts';
import { DEMO_CLIENT, openDemo } from '../../demo/index.ts';
import { createAgentEnd } from '../../link/index.ts';
import { identityOf, isClientName } from '../../local/index.ts';
import { instructions } from '../../mcp/tools.ts';
import { systemClock } from '../clock.ts';
import type { CliCommand } from '../command.ts';
import { EXIT } from '../exit-code.ts';
import { dataFolder, dataOption, textOption } from '../options.ts';
import { ownCommand } from '../own-command.ts';
import { type Served, serveMcp } from '../serve-mcp.ts';
import { connectAs } from '../service.ts';

/** A demo of its own, in this process. It ends with its one agent. */
function ownDemo(): Omit<Served, 'instructions'> {
  const demo = openDemo();
  return { agent: waitingSide(demo.forClient(DEMO_CLIENT), systemClock), leave: () => demo.operator.lock() };
}

/** The service that everybody shares. Its jobs go on when this agent leaves. */
function service(client: string, data: string | undefined): Omit<Served, 'instructions'> {
  const agent = createAgentEnd(connectAs(identityOf(client), data), systemClock);
  return {
    agent,
    async leave() {
      agent.close();
    },
  };
}

/** Public: contracts/v1/mcp.md. */
export const mcp: CliCommand = {
  name: 'mcp',
  summary: 'serve an AI agent over MCP on stdin and stdout',
  options: { client: { type: 'string' }, ...dataOption, environment: { type: 'string' } },
  async run({ io, options, stdio, script }) {
    const [client, data, environment] = [textOption(options, 'client'), dataFolder(options), textOption(options, 'environment')];
    const isDemo = environment === 'demo' && client === undefined && data === undefined;
    const isClient = client !== undefined && isClientName(client) && environment === undefined;
    if (!isDemo && !isClient) {
      io.err('twarrant mcp: say who the agent is: --client <name>. Or try it without a service: --environment demo');
      return EXIT.usage;
    }
    const told = instructions((args) => ownCommand({ script, options: {} }, args));
    const why = await serveMcp({ ...(isClient ? service(client, data) : ownDemo()), instructions: told }, stdio);
    // Whoever called this prints INTERNAL, without the text of what happened.
    if (why === 'unexpected') throw new Error('unexpected');
    return EXIT.ok;
  },
};
