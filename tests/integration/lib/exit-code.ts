/** Runs a command in the terminal it was started in, and writes down how it ended: winpty says something else when nobody sees its window. */
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';

// Ctrl+C reaches every program in the terminal, and this one has to tell how the other took it.
process.on('SIGINT', () => {});
const [file = '', executable = '', ...args] = process.argv.slice(2);
spawn(executable, args, { stdio: 'inherit' }).on('close', (code) => {
  writeFileSync(file, String(code));
});
