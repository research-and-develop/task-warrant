import assert from 'node:assert/strict';
import { it } from 'node:test';

import { destinationOf, destinationText, fitsPattern, IDENTITY } from '../../../../src/core/servers/server.ts';

it('a destination is a user, an address and a port, and comes back as it was', () => {
  for (const text of ['deploy@203.0.113.5', 'root@web-01.example.com:2222', 'a_b.c-d@localhost', 'deploy@[2001:db8::1]', 'deploy@[::ffff:203.0.113.5]:2222']) {
    assert.equal(destinationText(destinationOf(text) ?? assert.fail(text)), text);
  }
  assert.deepEqual(destinationOf('deploy@[::1]:2222'), { user: 'deploy', address: '::1', port: 2222 });
});

it('nothing gets through that means something to ssh or a shell', () => {
  const bad = ['', 'web-01', '@web-01', 'deploy@', 'deploy@-oProxyCommand=x', '-l@web-01', 'de ploy@web-01', 'deploy@web 01', 'deploy@web-01\nProxyCommand x', 'deploy@web-01\n', 'deploy@$(id)', 'deploy@a;b', 'deploy@%h', 'deploy@*',
    'deploy@web-01:0', 'deploy@web-01:65536', 'deploy@web-01:22x', 'deploy@2001:db8::1', 'deploy@[web-01]', 'deploy@[::1%eth0]', 'a@b@c', `deploy@${'a'.repeat(254)}`, `${'a'.repeat(33)}@b`, 'ssh://deploy@web-01'];
  for (const text of bad) assert.equal(destinationOf(text), null, JSON.stringify(text));
  for (const text of ['ssh-ed25519 AAAA', `ssh-ed25519 ${'A'.repeat(20)}\nx y`, `ssh-ed25519 ${'A'.repeat(20)} comment`, `* ${'A'.repeat(20)}`]) assert.equal(IDENTITY.test(text), false, text);
});

it('a pattern stands for names, and never for more than it says', () => {
  const names = ['web-01', 'web-02', 'my-web-01', 'db.eu', 'dbxeu', 'web'];
  const fitting = { 'web-01': ['web-01'], web: ['web'], '*': names, 'web*': ['web-01', 'web-02', 'web'], 'web-*': ['web-01', 'web-02'], '*-01': ['web-01', 'my-web-01'], '*web*1': ['web-01', 'my-web-01'], 'db.eu': ['db.eu'], 'db.*': ['db.eu'], 'we*eb': [], 'web-01*01': [], 'web-**': ['web-01', 'web-02'], '*b*e*b*': [], '.*': [] };
  for (const [pattern, wanted] of Object.entries(fitting)) assert.deepEqual(names.filter((name) => fitsPattern(name, pattern)), wanted, pattern);
  const before = performance.now();
  assert.equal(fitsPattern('a'.repeat(63), `${'*a'.repeat(30)}*b`), false);
  assert.ok(performance.now() - before < 50);
});
