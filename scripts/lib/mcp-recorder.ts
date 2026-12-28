/**
 * Sits between an MCP client and a server, passes everything on and writes it
 * down: `node mcp-recorder.ts <file> <command> [arguments]…`. The file holds
 * whatever was said, so whoever starts this deletes it.
 */
import { spawn } from 'node:child_process';
import { appendFileSync } from 'node:fs';

const [file, command, ...args] = process.argv.slice(2);
if (file === undefined || command === undefined) throw new Error('usage: mcp-recorder <file> <command> [arguments]');

const start = performance.now();
const note = (entry: object) => {
  appendFileSync(file, `${JSON.stringify({ at: Math.round(performance.now() - start), ...entry })}\n`);
};

/** Notes whole lines. What isn't JSON is noted as text. */
function listen(from: 'client' | 'server'): (chunk: string) => void {
  let rest = '';
  return (chunk) => {
    const lines = (rest + chunk).split('\n');
    rest = lines.pop() ?? '';
    for (const line of lines) note({ kind: 'message', from, message: parsed(line) });
  };
}

function parsed(line: string): unknown {
  try {
    return JSON.parse(line);
  } catch {
    return line;
  }
}

const server = spawn(command, args, { stdio: ['pipe', 'pipe', 'inherit'] });
note({ kind: 'started', client: process.ppid, server: server.pid });
const fromClient = listen('client');
const fromServer = listen('server');
process.stdin.setEncoding('utf8').on('data', (text: string) => {
  fromClient(text);
  server.stdin.write(text);
});
process.stdin.on('end', () => {
  note({ kind: 'input-closed' });
  server.stdin.end();
});
server.stdout.setEncoding('utf8').on('data', (text: string) => {
  fromServer(text);
  process.stdout.write(text);
});
// Either side may be gone already.
server.stdin.on('error', () => {});
process.stdout.on('error', () => {});
server.on('exit', (code) => {
  note({ kind: 'ended', code });
  process.exit(0);
});
