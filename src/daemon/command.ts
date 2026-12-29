import type { CliCommand } from '../cli/command.ts';
import { EXIT } from '../cli/exit-code.ts';
import { dataFolder, dataOption, textOption } from '../cli/options.ts';
import { ownCommand } from '../cli/own-command.ts';
import type { createDemo } from '../demo/index.ts';
import { createFolder } from '../local/index.ts';
import { serveDemo } from './serve.ts';

/** Calls `run` whenever somebody wants this process to end. */
export type OnStop = (run: () => void) => void;

/** Public: contracts/v1/service.md. */
export const daemonCommand = (onStop: OnStop, create?: typeof createDemo): CliCommand => ({
  name: 'twarrantd',
  summary: 'the TaskWarrant service, until Ctrl+C; the only environment so far is "demo"',
  options: { environment: { type: 'string' }, ...dataOption },
  async run(call) {
    const { io, options, stdio } = call;
    if (textOption(options, 'environment') !== 'demo') {
      io.err('twarrantd: say which environment: --environment demo');
      return EXIT.usage;
    }
    const data = dataFolder(options);
    const { promise: stopped, resolve: stop } = Promise.withResolvers<void>();
    let uncaught = false;
    stdio.onUncaught(() => {
      // Once more, while it is already ending: not even that works any more.
      if (uncaught) stdio.kill();
      uncaught = true;
      stop();
    });
    onStop(stop);
    await serveDemo(createFolder(data), { io, twarrant: (args) => ownCommand(call, args) }, stopped, create);
    // Whoever called this prints INTERNAL, without the text of what happened.
    if (uncaught) throw new Error('unexpected');
    return EXIT.ok;
  },
});
