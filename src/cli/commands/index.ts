import type { CliCommand } from '../command.ts';
import { audit } from './audit.ts';
import { clients } from './clients.ts';
import { lock } from './lock.ts';
import { mcp } from './mcp.ts';
import { notices } from './notices.ts';
import { password } from './password.ts';
import { secondFactor } from './second-factor.ts';
import { setup } from './setup.ts';
import { status } from './status.ts';
import { unlock } from './unlock.ts';
import { version } from './version.ts';

/** Every command, in the order `twarrant --help` lists them. */
export const COMMANDS: readonly CliCommand[] = [setup, unlock, lock, status, notices, audit, clients, password, secondFactor, mcp, version];
