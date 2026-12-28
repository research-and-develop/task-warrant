/** stdout will carry the MCP protocol, and untrusted text must be escaped: only the output seams may write. */
import { guard } from './lib/rule.ts';
import { named } from './lib/syntax.ts';

const OUTPUT: ReadonlySet<string> = new Set(['console', 'stdout', 'stderr']);

guard({
  name: 'only the output seam writes to stdout and stderr',
  files: ['src/**/*.ts'],
  find: (file) => named(file, OUTPUT),
  except: { 'src/cli/io.ts': 'the seam: escapes every line and writes it' },
  advice: 'write through CliIo (src/cli/io.ts)',
  bad: ["console.log('x');", "process.stdout.write('x');", "process['stderr'].write('x');", 'const { stdout } = process;'],
  good: ["io.out('stdout');", '// console.log'],
});
