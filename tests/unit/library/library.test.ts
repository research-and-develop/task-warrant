/** The scripts that come with TaskWarrant. What they do on real systems is for `npm run library`, which needs Docker. */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { it } from 'node:test';

import { guideToServers } from '../../../src/cli/guide-servers.ts';
import { argumentsOf } from '../../../src/core/scripts/arguments.ts';
import type { Script } from '../../../src/core/scripts/script.ts';
import { findScripts } from '../../../src/script-files/index.ts';
import { keyOf, lineOf, newKey } from '../../../src/ssh/index.ts';
import { type Said, startSshServer } from '../../lib/ssh/server.ts';
import { KIND } from '../runner/ssh-here.ts';
import { place, scriptOf } from '../runner/support.ts';

const LIBRARY = path.join(import.meta.dirname, '..', '..', '..', 'library');
const { found } = findScripts(LIBRARY);
const scripts = new Map(found.flatMap(({ read }): (readonly [string, Script])[] => (read.ok ? [[read.script.header.name, read.script]] : [])));
const named = (name: string): Script => scripts.get(name) ?? assert.fail(`there is no ${name}`);
const guide = guideToServers((args) => `twarrant ${args}`, '"C:/somewhere/library"');

it('each can be trusted, logs in, asks for no secret, and is called like its file', () => {
  assert.deepEqual(found.map(({ read }) => (read.ok ? [`${read.script.header.name}.sh`, read.script.header.login, read.script.header.secrets] : read)), found.map(({ place: at }) => [path.basename(at), 'ssh', []]));
  assert.deepEqual([...scripts].filter(([, { header }]) => header.changes === null).map(([name]) => name).sort(), ['check-server', 'study-server']);
});

it('every part for the server is used', () => {
  const used = new Set([...scripts.values()].flatMap(({ header }) => header.files));
  const parts = readdirSync(path.join(LIBRARY, 'server')).map((name) => `server/${name}`);
  assert.deepEqual([...used].sort(), parts.sort());
});

it('the parts for the server are right for a shell, and use nothing that only Bash has', async () => {
  for (const name of readdirSync(path.join(LIBRARY, 'server'))) {
    const text = readFileSync(path.join(LIBRARY, 'server', name), 'utf8');
    const ran = await place().run(scriptOf(`sh -n part.sh`, { files: [{ path: 'part.sh', text }], more: ['# file: part.sh'] }));
    assert.ok(ran.ended === 'by_itself' && ran.exitCode === 0 && ran.errors === '', `${name}: ${JSON.stringify(ran)}`);
    assert.doesNotMatch(text, /\[\[ |<<<|\blocal \w|\bfunction \w|&>/, name);
  }
});

it('the page for agents names each of them, and every run that it shows is allowed', () => {
  const text = guide.join('\n');
  for (const name of scripts.keys()) assert.match(text, new RegExp(`^ {3}${name} +\\S`, 'm'), name);
  const runs = guide.flatMap((line) => /^ {3}(do=\S+) (root=\S+)/.exec(line)?.slice(1) ?? []);
  const { header } = named('secure-logins');
  assert.equal(runs.length, 6);
  for (let at = 0; at < runs.length; at += 2) assert.ok(argumentsOf(header).parse(Object.fromEntries(runs.slice(at, at + 2).map((word) => word.split('=')))).ok, runs[at]);
  assert.ok(guide.length <= 90 && guide.every((line) => line.length <= 120), guide.find((line) => line.length > 120));
});

/** `secure-logins` against a server that answers as its own part there would. */
async function secures(answers: (input: Promise<string>, say: (out: string) => void) => Promise<Said>, offers = 'publickey') {
  const ssh = await startSshServer(KIND, { run: (command, input, _, say) => (command === 'true' ? { code: 0 } : answers(input, say)) });
  const key = keyOf(newKey()) ?? assert.fail('no key');
  ssh.keys.add(lineOf(key));
  ssh.offers = offers;
  const login = { user: 'deploy', address: '127.0.0.1', port: ssh.port, identity: ssh.identity, isOld: KIND === 'old', key };
  const ran = await place().run(named('secure-logins'), { login, args: { do: 'apply', root: 'with-key' } });
  await ssh.close();
  assert.ok(ran.ended === 'by_itself', JSON.stringify(ran));
  return { ssh, ...ran };
}

it('a second login proves the change, and then the server hears "keep"', async () => {
  let heard = '';
  const { ssh, output, errors, exitCode } = await secures(async (input, say) => {
    say('first\nPROVE IT\n');
    heard = await input;
    return { code: 0, out: 'DONE.\n' };
  });
  assert.deepEqual([heard, output, errors, exitCode], ['keep\n', 'first\nProved with a second login.\nDONE.\n', '', 0]);
  const sent = /echo ([A-Za-z0-9+/=]+) \| base64 -d/.exec(ssh.commands[0] ?? '')?.[1] ?? '';
  assert.equal(Buffer.from(sent, 'base64').toString(), ['people', 'secure-logins'].map((name) => readFileSync(path.join(LIBRARY, 'server', `${name}.sh`), 'utf8')).join(''));
  // Windows takes no command line above 32,767 characters.
  assert.ok((ssh.commands[0] ?? '').length < 30_000, `${ssh.commands[0]?.length} characters`);
  assert.match(ssh.commands[0] ?? '', / secure-logins apply with-key "\$\(id -un\)"$/);
});

it('as long as the server still takes passwords nothing is proved, and it may take the change back meanwhile', async () => {
  let heard: string | null = null;
  const { output, exitCode } = await secures(async (input, say) => {
    void input.then((text) => { heard = text; });
    say('PROVE IT\n');
    await new Promise((resolve) => setTimeout(resolve, 3_000));
    return { code: 4, out: 'TAKEN BACK: nobody could log in again.\n' };
  }, 'publickey,password');
  assert.equal(heard, null, 'it has not said "keep"');
  assert.match(output, /The second login did not prove it: the server still takes passwords\nTAKEN BACK/);
  assert.equal(exitCode, 4);
});
