import assert from 'node:assert/strict';
import { it } from 'node:test';

import { openerOf, openInBrowser } from '../../../src/opener/index.ts';

it('starts the system\'s own opener, by its full path', () => {
  assert.equal(openerOf({ platform: 'win32', env: {} })?.[0], 'C:\\Windows\\System32\\rundll32.exe');
  assert.equal(openerOf({ platform: 'darwin', env: {} })?.[0], '/usr/bin/open');
  for (const env of [{ DISPLAY: ':0' }, { WAYLAND_DISPLAY: 'wayland-0' }]) assert.equal(openerOf({ platform: 'linux', env })?.[0], '/usr/bin/xdg-open');
  assert.equal(openerOf({ platform: 'linux', env: { WSL_DISTRO_NAME: 'Ubuntu', DISPLAY: ':0' } })?.[0], '/mnt/c/Windows/System32/rundll32.exe');
});

it('starts none where nobody would see it, or when somebody doesn\'t want it', () => {
  assert.equal(openerOf({ platform: 'linux', env: {} }), null);
  for (const platform of ['win32', 'darwin', 'linux']) for (const env of [{ BROWSER: 'none' }, { SSH_CONNECTION: '1' }]) assert.equal(openerOf({ platform, env: { DISPLAY: ':0', ...env } }), null);
});

const LINK = `http://localhost:27613/#${'k'.repeat(22)}`;

it('opens our page and nothing else, whatever the service calls its address', async () => {
  // A host on which even our own address starts nothing: on this one a mistake would start a program.
  const host = { platform: 'linux', env: { get DISPLAY(): string { return assert.fail('it would have started something'); } } };
  const others = ['http://localhost:27613', 'http://localhost:27613/', LINK.slice(0, -1), LINK.replace('#', '?'), LINK.replace('#', 'x#'), LINK.replace('localhost', 'example.test'), LINK.replace(':27613', ''), LINK.replace('http', 'https'), `${LINK}k`, `${LINK} -x`, `${LINK}\n`, `${LINK.slice(0, -1)}&`, `x${LINK}`];
  for (const address of ['file:///C:/Windows/System32/calc.exe', 'calc.exe', '', ...others]) assert.equal(await openInBrowser(address, host), false, address);
});

it('says so when there is no such program', async () => {
  assert.equal(await openInBrowser(LINK, { platform: process.platform === 'win32' ? 'darwin' : 'win32', env: {} }), false);
});
