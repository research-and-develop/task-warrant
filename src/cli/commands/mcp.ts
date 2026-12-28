import { createDemo } from '../../demo/index.ts';
import type { CliCommand } from '../command.ts';
import { EXIT } from '../exit-code.ts';
import { serveMcp } from '../serve-mcp.ts';

/** Public: contracts/v1/mcp.md. */
export const mcp: CliCommand = {
  name: 'mcp',
  summary: 'serve an AI agent over MCP on stdin and stdout; the only environment so far is "demo"',
  options: { environment: { type: 'string' } },
  async run({ io, options, stdio }) {
    if (options['environment'] !== 'demo') {
      io.err('twarrant mcp: say which environment: --environment demo');
      return EXIT.usage;
    }
    const why = await serveMcp(createDemo(), stdio);
    // Whoever called this prints INTERNAL, without the text of what happened.
    if (why === 'unexpected') throw new Error('unexpected');
    return EXIT.ok;
  },
};
