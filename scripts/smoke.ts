/**
 * Packs the package, checks what is in it, installs it offline into an empty
 * project and runs the installed programs there. Run it through npm
 * (`npm run smoke`) after a build.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { globSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { ROOT } from './lib/paths.ts';

const npmCli = process.env['npm_execpath'];
assert.ok(npmCli !== undefined, 'run this through npm: npm run smoke');
const npm = (args: string[], cwd: string) =>
  execFileSync(process.execPath, [npmCli, ...args, '--offline', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd, encoding: 'utf8', stdio: 'pipe' });

const posix = (files: string[]) => files.map((file) => file.split(path.sep).join('/')).sort();

/** One compiled file per source file, and the scripts that come with it. */
const expected = [
  'README.md',
  'package.json',
  ...posix(globSync('library/**/*.sh', { cwd: ROOT })),
  ...posix(globSync('src/**/*.ts', { cwd: ROOT })).map((file) => file.replace(/^src\//, 'dist/').replace(/\.ts$/, '.js')),
].sort();

const work = mkdtempSync(path.join(tmpdir(), 'twarrant-smoke-'));
try {
  npm(['pack', '--pack-destination', work], ROOT);
  const [tarball] = readdirSync(work);
  assert.ok(tarball !== undefined, 'npm pack made no tarball');

  const consumer = path.join(work, 'consumer');
  mkdirSync(consumer);
  writeFileSync(path.join(consumer, 'package.json'), '{ "private": true }');
  npm(['install', path.join(work, tarball)], consumer);

  const modules = path.join(consumer, 'node_modules');
  const installed = path.join(modules, 'taskwarrant');
  assert.deepEqual(readdirSync(modules).filter((name) => !name.startsWith('.')), ['taskwarrant'], 'the package brings no other package');
  assert.deepEqual(posix(globSync('**/*.*', { cwd: installed })), expected, 'the packed files');
  for (const command of ['twarrant', 'twarrantd']) assert.ok(readdirSync(path.join(modules, '.bin')).includes(command), `npm links ${command}`);

  const manifest = JSON.parse(readFileSync(path.join(installed, 'package.json'), 'utf8')) as { version: string; bin: { twarrant: string; twarrantd: string } };
  const run = (file: string, ...args: string[]) => execFileSync(process.execPath, [path.join(installed, file), ...args], { cwd: consumer, encoding: 'utf8' });
  assert.equal(run(manifest.bin.twarrant, 'version'), `${manifest.version}\n`);
  assert.match(run(manifest.bin.twarrant, '--help'), /usage: twarrant/);
  assert.match(run(manifest.bin.twarrantd, '--help'), /usage: twarrantd/);
  const library = path.join(installed, 'library');
  assert.ok(run(manifest.bin.twarrant, 'help', 'servers').replaceAll('\\', '/').includes(`twarrant trust ${process.platform === 'win32' ? `"${library.replaceAll('\\', '/')}"` : `'${library}'`}`), 'the page for agents names the folder that was installed');
  assert.equal(run(manifest.bin.twarrant, 'scripts', library, '--json', '--data', path.join(work, 'data')).match(/"state":"new"/g)?.length, 4, 'its scripts can be trusted');
  console.log(`smoke: ${tarball} installs offline and runs (${expected.length} files)`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
