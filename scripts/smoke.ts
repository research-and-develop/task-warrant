/**
 * Packs the package, checks what is in it, installs it offline into an empty
 * project and runs the installed `twarrant` there. Run it through npm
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

/** One compiled file per source file, and nothing that isn't compiled from src/. */
const expected = [
  'README.md',
  'package.json',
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
  assert.ok(readdirSync(path.join(modules, '.bin')).includes('twarrant'), 'npm links the twarrant command');

  const manifest = JSON.parse(readFileSync(path.join(installed, 'package.json'), 'utf8')) as { version: string; bin: { twarrant: string } };
  const twarrant = (...args: string[]) => execFileSync(process.execPath, [path.join(installed, manifest.bin.twarrant), ...args], { cwd: consumer, encoding: 'utf8' });
  assert.equal(twarrant('version'), `${manifest.version}\n`);
  assert.match(twarrant('--help'), /usage: twarrant/);
  console.log(`smoke: ${tarball} installs offline and runs (${expected.length} files)`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
