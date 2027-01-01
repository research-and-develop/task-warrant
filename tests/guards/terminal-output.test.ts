/** stdout carries the MCP protocol, and untrusted text must be escaped: only the output seams may write. */
import { guard } from './lib/rule.ts';
import { named } from './lib/syntax.ts';

const OUTPUT: ReadonlySet<string> = new Set([
  ...['console', 'stdout', 'stderr', 'emitWarning'],
  // With descriptor 1 or 2 these write there too. `write` itself is in src/cli/stdio.ts.
  ...['writeSync', 'writevSync', 'writev', 'writeFile', 'writeFileSync', 'appendFile', 'appendFileSync', 'createWriteStream'],
]);

guard({
  name: 'only the output seam writes to stdout and stderr',
  files: ['src/**/*.ts'],
  find: (file) => named(file, OUTPUT),
  except: {
    'src/runner/on-linux.ts': 'reads what the guard of a script says',
    'src/runner/running.ts': 'reads what a script prints, and gives it back',
    'src/runner/run-folder.ts': 'writes the files of a run',
    'src/runner/shared-tmp.ts': 'hears whether its helper is there',
    'src/runner/own-ssh.ts': 'writes the settings of ssh for a run',
    'src/runner/login.ts': 'writes the settings of ssh for a run that logs in, and reads what ssh can do',
    'src/ssh/key-service.ts': 'writes the file that leads ssh to the key service on Windows',
    'src/cli/io.ts': 'the seam: escapes every line and writes it',
    'src/cli/terminal.ts': 'the seam for questions: only on a terminal, and it escapes every line too',
    'src/local/keep-bytes.ts': 'writes the sign-in and the trusted scripts, through a descriptor that it has just opened',
    'src/local/other-folder.ts': 'writes the copies of a backup, each under a name that is checked, in the folder that the operator gave',
    'src/local/keys.ts': 'makes the file of a new key, in a folder that was checked, and never replaces one',
  },
  advice: 'write through CliIo (src/cli/io.ts)',
  bad: ["console.log('x');", "process.stdout.write('x');", "process['stderr'].write('x');", 'const { stdout } = process;', 'writeSync(1, text);', "writeFileSync('/dev/stderr', text);", 'process.emitWarning(text);'],
  good: ["io.out('stdout');", '// console.log'],
});
