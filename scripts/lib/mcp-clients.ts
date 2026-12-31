/** The MCP clients we check, and how each is started with only our server and without the user's own settings. */
import { existsSync } from 'node:fs';
import path from 'node:path';

type Command = readonly [string, ...string[]];

export interface May {
  /** Nobody has to be asked before a job starts. */
  readonly run: boolean;
  /** Write files in its folder, and use a shell. */
  readonly write: boolean;
}

export interface Client {
  readonly name: string;
  /** Its name for `twarrant clients add`. */
  readonly id: string;
  /** How to start it, or null when it isn't installed. */
  find(): Command | null;
  arguments(server: Command, prompt: string, may: May): readonly string[];
  /** Asks a person before a tool that doesn't say it is harmless. */
  readonly asksFirst: boolean;
}

const WINDOWS = process.platform === 'win32';

function onPath(name: string): string | null {
  const folders = (process.env['PATH'] ?? '').split(path.delimiter).filter((folder) => path.isAbsolute(folder));
  return folders.map((folder) => path.join(folder, name)).find((file) => existsSync(file)) ?? null;
}

/** npm's .cmd files need a shell, which would read the prompt as code. So on Windows this looks for what they start. */
function installed(name: string, script: string): Command | null {
  if (!WINDOWS) {
    const file = onPath(name);
    return file === null ? null : [file];
  }
  const program = onPath(`${name}.exe`);
  if (program !== null) return [program];
  const shim = onPath(`${name}.cmd`);
  const target = shim === null ? null : path.join(path.dirname(shim), 'node_modules', ...script.split('/'));
  return target !== null && existsSync(target) ? [process.execPath, target] : null;
}

const claude: Client = {
  name: 'Claude Code',
  id: 'claude',
  asksFirst: false,
  find: () => installed('claude', '@anthropic-ai/claude-code/cli.js'),
  arguments: ([command, ...args], prompt, may) => [
    ...['-p', prompt],
    ...['--mcp-config', JSON.stringify({ mcpServers: { demo: { command, args } } }), '--strict-mcp-config'],
    ...['--allowedTools', ['mcp__demo', ...(may.write ? ['Read', 'Write', 'Edit', 'Bash'] : [])].join(',')],
    ...['--tools', may.write ? 'Read,Write,Edit,Bash' : ''],
    ...['--setting-sources', ''],
    '--no-session-persistence',
  ],
};

/** A JSON text or list of texts is also valid TOML. */
const setting = (name: string, value: string | readonly string[]): string[] => ['-c', `mcp_servers.demo.${name}=${JSON.stringify(value)}`];

const codex: Client = {
  name: 'Codex',
  id: 'codex',
  asksFirst: true,
  find: () => installed('codex', '@openai/codex/bin/codex.js'),
  arguments: ([command, ...args], prompt, may) => [
    ...['exec', '--ignore-user-config', '--ignore-rules', '--ephemeral', '--skip-git-repo-check'],
    ...['--sandbox', may.write ? 'workspace-write' : 'read-only'],
    // Without a sandbox of Windows it would write nothing there. Nobody is there to be asked.
    ...(may.write ? ['-c', 'windows.sandbox="unelevated"', '-c', 'approval_policy="never"'] : []),
    ...setting('command', command),
    ...setting('args', args),
    ...(may.run ? setting('tools.twarrant_jobs_run.approval_mode', 'approve') : []),
    prompt,
  ],
};

export const CLIENTS: readonly Client[] = [claude, codex];
