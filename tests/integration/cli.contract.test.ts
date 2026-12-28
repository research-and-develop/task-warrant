/** contracts/v1/cli.md and the command line of contracts/v1/service.md, case by case from their fixtures. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { readFixture } from '../lib/matching.ts';
import { commandUnderTest, runOnce, serviceUnderTest } from './lib/executable.ts';

type StreamRule = { readonly equals: string } | { readonly matches: string };

interface CliFixture {
  readonly cases: readonly {
    readonly name: string;
    readonly args: readonly string[];
    readonly exitCode: number;
    readonly stdout: StreamRule;
    readonly stderr: StreamRule;
  }[];
}

function assertStream(actual: string, rule: StreamRule, stream: string): void {
  if ('equals' in rule) assert.equal(actual, rule.equals, stream);
  else assert.match(actual, new RegExp(rule.matches), stream);
}

for (const [name, commandOf] of [['cli', commandUnderTest], ['twarrantd', serviceUnderTest]] as const) {
  describe(`${name} contract v1`, () => {
    const command = commandOf();

    for (const expected of readFixture<CliFixture>(name).cases) {
      it(expected.name, () => {
        const outcome = runOnce(command, expected.args);
        assertStream(outcome.stderr, expected.stderr, 'stderr');
        assertStream(outcome.stdout, expected.stdout, 'stdout');
        assert.equal(outcome.exitCode, expected.exitCode, 'exit code');
      });
    }
  });
}
