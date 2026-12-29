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

it('opens our page and nothing else, whatever the service calls its address', async () => {
  // A host on which even our own address starts nothing: on this one a mistake would start a program.
  const host = { platform: 'linux', env: { get DISPLAY(): string { return assert.fail('it would have started something'); } } };
  for (const address of ['file:///C:/Windows/System32/calc.exe', 'calc.exe', 'http://localhost:27613/x', 'http://localhost:27613 -x', 'https://localhost:27613', 'http://localhost', 'http://example.test:27613', 'http://localhost:27613\n', '']) assert.equal(await openInBrowser(address, host), false, address);
});

it('says so when there is no such program', async () => {
  assert.equal(await openInBrowser('http://localhost:27613', { platform: process.platform === 'darwin' ? 'win32' : 'darwin', env: {} }), false);
});
