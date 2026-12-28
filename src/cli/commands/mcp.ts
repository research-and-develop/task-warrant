import { waitingSide } from '../../core/jobs/waiting.ts';
import { createDemo, DEMO_CLIENT } from '../../demo/index.ts';
import { createAgentEnd } from '../../link/index.ts';
import { identityOf, isClientName } from '../../local/index.ts';
import { systemClock } from '../clock.ts';
import type { CliCommand } from '../command.ts';
import { EXIT } from '../exit-code.ts';
import { dataFolder, dataOption, textOption } from '../options.ts';
import { type Served, serveMcp } from '../serve-mcp.ts';
import { connectAs } from '../service.ts';

/** A demo of its own, in this process. It ends with its one agent. */
function ownDemo(): Served {
  const demo = createDemo();
  return { agent: waitingSide(demo.forClient(DEMO_CLIENT), systemClock), leave: () => demo.operator.lock() };
}

/** The service that everybody shares. Its jobs go on when this agent leaves. */
function service(client: string, data: string | undefined): Served {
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
  async run({ io, options, stdio }) {
    const [client, data, environment] = [textOption(options, 'client'), dataFolder(options), textOption(options, 'environment')];
    const isDemo = environment === 'demo' && client === undefined && data === undefined;
    const isClient = client !== undefined && isClientName(client) && environment === undefined;
    if (!isDemo && !isClient) {
      io.err('twarrant mcp: say who the agent is: --client <name>. Or try it without a service: --environment demo');
      return EXIT.usage;
    }
    const why = await serveMcp(isClient ? service(client, data) : ownDemo(), stdio);
    // Whoever called this prints INTERNAL, without the text of what happened.
    if (why === 'unexpected') throw new Error('unexpected');
    return EXIT.ok;
  },
};
