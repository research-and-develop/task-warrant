import type { CliCommand } from '../command.ts';
import { mcp } from './mcp.ts';
import { version } from './version.ts';

/** Every command, in the order `twarrant --help` lists them. */
export const COMMANDS: readonly CliCommand[] = [mcp, version];
