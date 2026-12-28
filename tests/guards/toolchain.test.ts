/**
 * What gets installed here is exactly what was reviewed. Adding or bumping a
 * package means reviewing it and changing this list in the same commit
 * (docs/development.md#dependencies).
 */
import assert from 'node:assert/strict';
import { it } from 'node:test';

import { readJson, readText } from './lib/files.ts';

const REVIEWED: Readonly<Record<string, string>> = {
  '@types/node': '26.6.12',
  typescript: '7.1.2',
  'undici-types': '8.9.0',
};
/** The compiler itself, one optional package per platform, released together with `typescript`. */
const COMPILER_PLATFORM = /^@typescript\/typescript-[a-z0-9]+-[a-z0-9]+$/;

interface LockEntry {
  readonly version?: string;
  readonly resolved?: string;
  readonly integrity?: string;
  readonly dev?: boolean;
  readonly hasInstallScript?: boolean;
}
interface Manifest {
  readonly engines: { readonly node: string };
  readonly devEngines: { readonly runtime: { readonly version: string } };
  readonly devDependencies: Readonly<Record<string, string>>;
  readonly [field: string]: unknown;
}

const manifest = readJson('package.json') as Manifest;
const lock = readJson('package-lock.json') as { readonly packages: Readonly<Record<string, LockEntry>> };
const locked = Object.entries(lock.packages)
  .filter(([key]) => key !== '')
  .map(([key, entry]) => ({ name: key.replace(/^.*node_modules\//, ''), ...entry }));

it('there are no runtime packages', () => {
  for (const field of ['dependencies', 'optionalDependencies', 'peerDependencies', 'bundleDependencies', 'bundledDependencies', 'overrides']) {
    assert.equal(manifest[field], undefined, `package.json must not have "${field}"`);
  }
  assert.deepEqual(locked.filter((entry) => entry.dev !== true).map(({ name }) => name), []);
});

it('the lockfile holds the reviewed packages in the reviewed versions, and no other', () => {
  const others = locked.filter(({ name }) => !COMPILER_PLATFORM.test(name));
  assert.deepEqual(Object.fromEntries(others.map(({ name, version }) => [name, version])), REVIEWED);
  const strayed = locked.filter(({ name, version }) => COMPILER_PLATFORM.test(name) && version !== REVIEWED['typescript']);
  assert.deepEqual(strayed, []);
});

it('package.json pins exact, reviewed versions', () => {
  for (const [name, version] of Object.entries(manifest.devDependencies)) assert.equal(version, REVIEWED[name], name);
});

it('every package comes from the npm registry, with a SHA-512 hash and without an install script', () => {
  const doubtful = locked.filter(
    (entry) =>
      entry.resolved?.startsWith('https://registry.npmjs.org/') !== true ||
      entry.integrity?.startsWith('sha512-') !== true ||
      entry.hasInstallScript === true,
  );
  assert.deepEqual(doubtful, []);
});

/** What a line-based file sets, without comments. */
const settings = (text: string): string[] => text.split('\n').filter((line) => line.trim() !== '' && !/^\s*[#;]/.test(line));
/** All of them, in this order: npm lets a later line win over an earlier one. */
const INSTALL_RULES = ['ignore-scripts=true', 'save-exact=true', 'engine-strict=true', 'allow-git=none', 'allow-remote=none', 'min-release-age=7', 'fund=false'];

it('.npmrc holds the install rules and nothing that could undo one', () => {
  const npmrc = readText('.npmrc');
  assert.deepEqual(settings(npmrc), INSTALL_RULES);
  for (const line of ['ignore-scripts=false', 'registry=https://example.test/', ' min-release-age=0']) assert.notDeepEqual(settings(`${npmrc}${line}\n`), INSTALL_RULES);
});

it('.nvmrc, engines and devEngines name the same Node', () => {
  const pinned = readText('.nvmrc').trim();
  const major = Number.parseInt(pinned, 10);
  assert.equal(manifest.engines.node, `>=${major}`);
  assert.equal(manifest.devEngines.runtime.version, `>=${pinned} <${major + 1}`);
});
