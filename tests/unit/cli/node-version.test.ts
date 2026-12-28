import assert from 'node:assert/strict';
import { it } from 'node:test';

import { MIN_NODE_MAJOR, oldNodeLine } from '../../../src/cli/node-version.ts';
import manifest from '../../../package.json' with { type: 'json' };

it('an older Node gets one line that names both versions', () => {
  assert.equal(oldNodeLine('24.24.0'), 'twarrant needs Node 26 or later, but this is Node 24.24.0.');
});

it('the minimum and anything newer pass', () => {
  assert.equal(oldNodeLine('26.0.0'), null);
  assert.equal(oldNodeLine('30.1.2'), null);
});

it('the minimum is the one package.json declares', () => {
  assert.equal(manifest.engines.node, `>=${MIN_NODE_MAJOR}`);
});
