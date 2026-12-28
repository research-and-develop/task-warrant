import type { CliCommand } from '../command.ts';
import { EXIT } from '../exit-code.ts';
import { packageVersion } from '../package-version.ts';

export const version: CliCommand = {
  name: 'version',
  summary: 'print the version',
  options: {},
  run({ io }) {
    io.out(packageVersion());
    return EXIT.ok;
  },
};
