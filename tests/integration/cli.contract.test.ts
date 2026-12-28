/** contracts/v1/cli.md against the executable, case by case from the fixture. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

import { commandUnderTest, ROOT, runOnce } from './lib/executable.ts';

type StreamRule = { readonly equals: string } | { readonly matches: string };

interface CliFixture {
  readonly contract: 'cli';
  readonly contractVersion: 1;
  readonly cases: readonly {
    readonly name: string;
    readonly args: readonly string[];
    readonly exitCode: number;
    readonly stdout: StreamRule;
    readonly stderr: StreamRule;
  }[];
}

const fixture = JSON.parse(readFileSync(path.join(ROOT, 'tests/fixtures/v1/cli.json'), 'utf8')) as CliFixture;

function assertStream(actual: string, rule: StreamRule, stream: string): void {
  if ('equals' in rule) assert.equal(actual, rule.equals, stream);
  else assert.match(actual, new RegExp(rule.matches), stream);
}

describe('cli contract v1', () => {
  const command = commandUnderTest();

  for (const expected of fixture.cases) {
    it(expected.name, () => {
      const outcome = runOnce(command, expected.args);
      assertStream(outcome.stderr, expected.stderr, 'stderr');
      assertStream(outcome.stdout, expected.stdout, 'stdout');
      assert.equal(outcome.exitCode, expected.exitCode, 'exit code');
    });
  }
});
