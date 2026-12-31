import type { CommandCall } from './command.ts';
import { ownCommand } from './own-command.ts';

const SHOWN = 5;

/** Secrets that scripts want and that were never set, with a command for each, to be copied. `server` null: whichever it is for. */
export function missingText(call: Pick<CommandCall, 'script' | 'options'>, missing: readonly string[], server: string | null = null): readonly string[] {
  if (missing.length === 0) return [];
  const command = (secret: string): string => `   ${ownCommand(call, `secrets set ${secret} ${server ?? '<server>'}`)}`;
  return [`Your scripts also want ${missing.join(', ')}${server === null ? ', and no server has that yet' : ' there'}:`, '', ...missing.slice(0, SHOWN).map(command), ''];
}
