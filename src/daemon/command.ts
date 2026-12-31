import type { CliCommand } from '../cli/command.ts';
import { EXIT } from '../cli/exit-code.ts';
import { dataFolder, dataOption, numberOption, textOption, UsageProblem } from '../cli/options.ts';
import { ownCommand } from '../cli/own-command.ts';
import type { createDemo } from '../demo/index.ts';
import { createFolder, IN_WSL } from '../local/index.ts';
import { pageScripts } from '../page/index.ts';
import { PAGE_PORT, PAGE_PORT_WSL } from './page.ts';
import { serveDemo } from './serve.ts';

/** Calls `run` whenever somebody wants this process to end. */
export type OnStop = (run: () => void) => void;

/** Public: contracts/v1/service.md. */
export const daemonCommand = (onStop: OnStop, create?: typeof createDemo, scripts = pageScripts): CliCommand => ({
  name: 'twarrantd',
  summary: 'the TaskWarrant service, until Ctrl+C; the only environment so far is "demo"',
  options: { environment: { type: 'string' }, 'page-port': { type: 'string' }, ...dataOption },
  async run(call) {
    const { io, options, stdio } = call;
    if (textOption(options, 'environment') !== 'demo') {
      io.err('twarrantd: say which environment: --environment demo');
      return EXIT.usage;
    }
    const data = dataFolder(options);
    const usual = IN_WSL ? PAGE_PORT_WSL : PAGE_PORT;
    const port = options['page-port'] === 'none' ? null : (numberOption(options, 'page-port', { min: 0, max: 65_535 }) ?? usual);
    // A browser leaves port 80 out of the address, and the others below belong to the system.
    if (port !== null && port > 0 && port < 1_024) throw new UsageProblem('--page-port must be 1024 or more, 0 for any free one, or none');
    const { promise: stopped, resolve: stop } = Promise.withResolvers<void>();
    let uncaught = false;
    stdio.onUncaught(() => {
      // Once more, while it is already ending: not even that works any more.
      if (uncaught) stdio.kill();
      uncaught = true;
      stop();
    });
    onStop(stop);
    await serveDemo(createFolder(data), { io, twarrant: (args) => ownCommand(call, args), page: port === null ? null : { port, scripts }, runScript: (order, base, signal) => call.runScript(order, base, signal) }, stopped, create);
    // Whoever called this prints INTERNAL, without the text of what happened.
    if (uncaught) throw new Error('unexpected');
    return EXIT.ok;
  },
});
