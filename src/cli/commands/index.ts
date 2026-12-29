import type { CliCommand } from '../command.ts';
import { audit } from './audit.ts';
import { clients } from './clients.ts';
import { lock } from './lock.ts';
import { mcp } from './mcp.ts';
import { status } from './status.ts';
import { version } from './version.ts';

/** Every command, in the order `twarrant --help` lists them. */
export const COMMANDS: readonly CliCommand[] = [status, lock, audit, clients, mcp, version];
