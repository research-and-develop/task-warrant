/** What a script gets, and what it doesn't: seen by scripts in every language. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

import { LANGUAGES } from '../../../src/core/scripts/header.ts';
import { hostWith, ON_WINDOWS, place, scriptOf } from './support.ts';

const SECRETS = ['# secret: DB_PASSWORD', '# secret: API_KEY'];
/** One that is never found again, to see what arrives. */
const plain = (value: string) => (_: string, name: string) => (name === 'DB_PASSWORD' ? value : 'another-one');

/** Prints it as numbers, so that nothing on the way is hidden or repaired. */
const PRINTS = {
  bash: 'printf %s "$DB_PASSWORD" | od -An -v -tx1 | tr -d " \\n"',
  sh: 'printf %s "$DB_PASSWORD" | od -An -v -tx1 | tr -d " \\n"',
  python3: 'import os\nprint(os.environ["DB_PASSWORD"].encode().hex(), end="")',
  node: 'process.stdout.write(Buffer.from(process.env.DB_PASSWORD).toString("hex"))',
} as const;

const OF_THE_SYSTEM = ON_WINDOWS
  ? ['SystemRoot', 'SystemDrive', 'windir', 'ComSpec', 'PATHEXT', 'TEMP', 'TMP', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'APPDATA', 'LOCALAPPDATA', 'USERNAME', 'USERDOMAIN', 'LOGONSERVER', 'MSYS2_ENV_CONV_EXCL']
  : ['TWARRANT_RUN'];
const ALWAYS = ['PATH', 'HOME', 'TMPDIR', 'LANG', 'PYTHONUTF8', 'TERM', 'GIT_CONFIG_COUNT', 'GIT_CONFIG_KEY_0', 'GIT_CONFIG_VALUE_0', 'GIT_TERMINAL_PROMPT', 'GCM_INTERACTIVE', 'TWARRANT_TARGET', ...OF_THE_SYSTEM];

describe('a script gets', { concurrency: true }, () => {
  it('its secrets, its arguments and the target, and nothing else', async () => {
    const { run, base } = place();
    const script = scriptOf('for (const [name, value] of Object.entries(process.env)) console.log(`${name}=${value}`);', { language: 'node', more: ['// secret: DB_PASSWORD', '// arg: limit number 1 9', '// arg: a-service name'] });
    process.env['TWARRANT_TEST_OF_THE_OPERATOR'] = 'theirs';
    const ran = await run(script, { args: { limit: 5, 'a-service': 'nginx' }, secretOf: () => 'geheim-geheim' });
    delete process.env['TWARRANT_TEST_OF_THE_OPERATOR'];
    assert.ok(ran.ended === 'by_itself' && ran.exitCode === 0, JSON.stringify(ran));
    const env = Object.fromEntries(ran.output.trimEnd().split('\n').map((line) => [line.slice(0, line.indexOf('=')).toLowerCase(), line.slice(line.indexOf('=') + 1)]));
    assert.deepEqual(Object.keys(env).sort(), [...ALWAYS, 'DB_PASSWORD', 'ARG_LIMIT', 'ARG_A_SERVICE'].map((name) => name.toLowerCase()).sort());
    assert.deepEqual([env['twarrant_target'], env['arg_limit'], env['arg_a_service'], env['db_password']], ['web-01', '5', 'nginx', '[DB_PASSWORD]']);
    for (const name of ['home', 'tmpdir', ...(ON_WINDOWS ? ['userprofile', 'temp', 'appdata', 'localappdata'] : [])]) assert.ok(env[name]?.startsWith(base), `${name} is a folder of this run`);
    if (ON_WINDOWS) assert.deepEqual([env['username'], `${env['homedrive'] ?? ''}${env['homepath'] ?? ''}`], ['twarrant', env['userprofile']]);
  });

  for (const language of LANGUAGES) {
    it(`every value unchanged, in ${language}`, async () => {
      const { run } = place();
      const more = language === 'node' ? SECRETS.map((line) => line.replace('#', '//')) : SECRETS;
      const script = scriptOf(PRINTS[language], { language, more });
      for (const value of ['pä$$ "w`o\'rd%PATH%\\ {}[]&|<>^!~', '/etc/passwd:/usr/bin', ' -n two\nlines\n']) {
        const ran = await run(script, { secretOf: plain(value) });
        assert.ok(ran.ended === 'by_itself' && ran.exitCode === 0, JSON.stringify(ran));
        assert.equal(Buffer.from(ran.output, 'hex').toString(), value);
      }
    });
  }

  it('its files, and an empty home, in the folder that it runs in', async () => {
    const { run } = place();
    const files = [{ path: 'lib/format.sh', text: 'format() { echo "<$1>"; }\n' }];
    const ran = await run(scriptOf('. lib/format.sh\nformat "$(ls -A "$HOME" | wc -l | tr -d " ")"\n. "$(dirname "$0")/lib/format.sh"\nformat "$(ls)"\nread -r line || echo "no input"', { more: ['# file: lib/format.sh'], files }));
    assert.ok(ran.ended === 'by_itself');
    assert.deepEqual([ran.output, ran.errors], ['<0>\n<disk-report.sh\nlib\npackage.json>\nno input\n', '']);
  });

  it('a file that is called like the script would be, beside it', async () => {
    const { run, left } = place();
    const ran = await run(scriptOf('. ./disk-report.sh', { more: ['# file: disk-report.sh'], files: [{ path: 'disk-report.sh', text: 'echo the other\n' }] }));
    assert.ok(ran.ended === 'by_itself' && ran.output === 'the other\n', JSON.stringify(ran));
    const folder = await run(scriptOf('. ./disk-report.sh/a', { more: ['# file: disk-report.sh/a'], files: [{ path: 'disk-report.sh/a', text: 'echo inside\n' }] }));
    assert.ok(folder.ended === 'by_itself' && folder.output === 'inside\n', JSON.stringify(folder));
    const impossible = scriptOf('echo', { more: ['# file: lib', '# file: lib/a.sh'], files: [{ path: 'lib', text: '' }, { path: 'lib/a.sh', text: '' }] });
    assert.deepEqual([await run(impossible), left()], [{ ended: 'not_started', why: 'no_folder' }, []]);
  });

  it('no way to a login of the operator that ssh or git would find by itself', async () => {
    const { run, base } = place();
    const ran = await run(scriptOf(String.raw`git config --get-all credential.helper | tail -n 1 | od -c | head -n 1
git -c credential.helper=mine config --get-all credential.helper | tail -n 1
ssh -o ProxyCommand=true -v nobody@localhost 2>&1 | sed -n 's/^debug1: identity file \(.*\) type .*/\1/p'
ssh -G localhost | sed -n 's/^userknownhostsfile //p'`));
    assert.ok(ran.ended === 'by_itself', JSON.stringify(ran));
    const [helper = '', own, ...files] = ran.output.trimEnd().split('\n');
    assert.deepEqual([helper.includes('\\n'), own], [true, 'mine'], ran.output);
    assert.ok(files.length >= 2, ran.output);
    const folder = path.basename(base);
    for (const file of files) assert.ok(file.includes(`/${folder}/${process.pid}-`), file);
  });

  it('no settings of Node from a folder above, for both kinds of module', async () => {
    const { run, outer } = place();
    for (const type of ['module', 'commonjs']) {
      writeFileSync(path.join(outer, 'package.json'), JSON.stringify({ type }));
      for (const body of ['console.log(typeof require);', 'import os from "node:os"; console.log(typeof os);']) {
        const ran = await run(scriptOf(body, { language: 'node' }));
        assert.ok(ran.ended === 'by_itself' && ran.exitCode === 0, JSON.stringify(ran));
      }
    }
  });

  it('no program from the folder it runs in, or from one that depends on it', async () => {
    const { run } = place();
    const separator = ON_WINDOWS ? ';' : ':';
    const ran = await run(scriptOf('printf %s "$PATH"'), { host: { env: { ...process.env, PATH: ['.', '', 'bin', process.env['PATH']].join(separator) } } });
    assert.ok(ran.ended === 'by_itself');
    assert.ok(ran.output.split(':').every((folder) => folder.startsWith('/')), ran.output);
  });

  if (ON_WINDOWS) {
    it('the programs of Git before those of Windows, which has others under the same names', async () => {
      const git = path.resolve(execFileSync('git', ['--exec-path'], { encoding: 'utf8' }).trim(), '..', '..', '..');
      const PATH = [path.join(process.env['SystemRoot'] ?? '', 'System32'), path.join(git, 'cmd')].join(';');
      const ran = await place().run(scriptOf('command -v sort find'), { host: { env: { SystemRoot: process.env['SystemRoot'], PATH } } });
      assert.ok(ran.ended === 'by_itself' && ran.output === '/usr/bin/sort\n/usr/bin/find\n', JSON.stringify(ran));
    });
  }
});

describe('a script doesn\'t start', () => {
  it('without a value for each of its secrets, or without its program', async () => {
    const { run, left } = place();
    assert.deepEqual(await run(scriptOf('echo', { more: SECRETS }), { secretOf: (_, name) => (name === 'API_KEY' ? null : 'x') }), { ended: 'not_started', why: 'no_secret' });
    const nothing = hostWith({ env: { SystemRoot: process.env['SystemRoot'] } });
    assert.deepEqual([await run(scriptOf('echo'), { host: nothing }), left()], [{ ended: 'not_started', why: 'no_program' }, []]);
  });

  it('when its folder can\'t be made', async () => {
    const { run, base } = place();
    writeFileSync(base, 'a file');
    assert.deepEqual(await run(scriptOf('echo')), { ended: 'not_started', why: 'no_folder' });
  });
});

it('the script runs in a folder with any name', async () => {
  for (const name of ['O\'Brien', 'a{b,c}', 'two words', '$HOME & %PATH%', 'ä[1]']) {
    const { run } = place(name);
    for (const language of ['bash', 'node'] as const) {
      const ran = await run(scriptOf(language === 'bash' ? 'echo "$(ls "$HOME" | wc -l | tr -d " ")"' : 'console.log(0)', { language }));
      assert.ok(ran.ended === 'by_itself' && ran.output === '0\n', `${name} ${JSON.stringify(ran)}`);
    }
  }
});

it('a folder that the script closed is removed all the same', async () => {
  const { run, left } = place();
  const ran = await run(scriptOf('mkdir -p "$HOME/a/b"; echo x > "$HOME/a/b/c"; chmod 500 "$HOME/a/b" "$HOME/a"'));
  assert.deepEqual([ran.ended === 'by_itself' && ran.isRemoved, left()], [true, []]);
});

it('what a run leaves behind is removed, and nothing that it linked to', async () => {
  const { run, base, outer, left } = place();
  const [gone, alive, other] = [`${2 ** 31 - 5}-${'a'.repeat(16)}`, `${process.ppid}-${'b'.repeat(16)}`, 'other'];
  for (const name of [gone, alive, other]) mkdirSync(path.join(base, name), { recursive: true });
  const precious = path.join(outer, 'precious');
  mkdirSync(precious);
  writeFileSync(path.join(precious, 'file'), 'x');
  symlinkSync(precious, path.join(base, gone, 'link'), 'junction');
  await run(scriptOf('mkdir -p "$HOME/a/b"; echo x > "$HOME/a/b/c"; chmod 400 "$HOME/a/b/c"'));
  assert.deepEqual(left().sort(), [alive, other].sort());
  const ran = await run(scriptOf(`cat "${path.join(precious, 'file').replaceAll('\\', '/')}"`));
  assert.ok(ran.ended === 'by_itself' && ran.output === 'x');
});
