/** Commands for a person to copy. They work in every folder, also when `twarrant` is not installed. */
import type { CommandCall } from './command.ts';

/** A path, for Git Bash, PowerShell and cmd alike, or for a shell on Linux. */
export const quoted = (path: string): string => (/^([a-z]:[\\/]|\\\\)/i.test(path) ? `"${path.replaceAll('\\', '/')}"` : `'${path.replaceAll("'", "'\\''")}'`);

const isInstalled = (script: string): boolean => /[\\/]node_modules[\\/]/.test(script);

/** What to type for this program with these arguments, and with the folder if one was given. */
export function ownCommand({ script, options }: Pick<CommandCall, 'script' | 'options'>, args: string): string {
  return `${isInstalled(script) ? 'twarrant' : `node ${quoted(script)}`} ${args}${dataOf(options)}`;
}

/** What an agent has to start. Always with the path, because it can't start the `twarrant.cmd` that npm makes on Windows. */
export function serverCommand({ script, options }: Pick<CommandCall, 'script' | 'options'>, client: string): string {
  return `node ${quoted(script)} mcp --client ${client}${dataOf(options)}`;
}

const dataOf = ({ data }: CommandCall['options']): string => (typeof data === 'string' ? ` --data ${quoted(data)}` : '');
