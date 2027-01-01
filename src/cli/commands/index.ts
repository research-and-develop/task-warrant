import type { CliCommand } from '../command.ts';
import { audit } from './audit.ts';
import { backup } from './backup.ts';
import { clients } from './clients.ts';
import { lock } from './lock.ts';
import { mcp } from './mcp.ts';
import { notices } from './notices.ts';
import { password } from './password.ts';
import { restore } from './restore.ts';
import { scripts } from './scripts.ts';
import { secondFactor } from './second-factor.ts';
import { secrets } from './secrets.ts';
import { servers } from './servers.ts';
import { setup } from './setup.ts';
import { status } from './status.ts';
import { trust } from './trust.ts';
import { tryScript } from './try.ts';
import { unlock } from './unlock.ts';
import { untrust } from './untrust.ts';
import { version } from './version.ts';

/** Every command, in the order `twarrant --help` lists them. */
export const COMMANDS: readonly CliCommand[] = [setup, unlock, lock, status, notices, audit, servers, secrets, backup, restore, scripts, trust, untrust, tryScript, clients, password, secondFactor, mcp, version];
