/** contracts/v1/host.disk_usage.md against the decision and the result schema, case by case from the fixture. In-process. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { diskUsage } from '../../../../src/core/operations/disk-usage.ts';
import { type Context, decide } from '../../../../src/core/policy/decide.ts';

interface Given {
  readonly now: string;
  readonly session: { readonly state: string; readonly end?: string };
  readonly client: string;
  readonly environment: string;
  readonly warrants: readonly { readonly end: string }[];
}

interface Fixture {
  readonly given: Given;
  readonly cases: readonly {
    readonly name: string;
    readonly given?: Partial<Given>;
    readonly request: unknown;
    readonly status: 'allowed' | 'invalid' | 'locked' | 'denied';
    readonly callsTarget: boolean;
  }[];
  readonly results: readonly { readonly name: string; readonly value: unknown; readonly valid: boolean }[];
}

const fixture = JSON.parse(readFileSync(new URL('../../../fixtures/v1/host.disk_usage.json', import.meta.url), 'utf8')) as Fixture;

/** A missing end stays missing: the decision has to refuse it. */
const withEnd = <T extends { readonly end?: string }>(value: T) =>
  value.end === undefined ? value : { ...value, end: value.end === 'never' ? 'never' : Date.parse(value.end) };

function contextOf(given: Given): Context {
  const { client, environment } = given;
  return {
    now: Date.parse(given.now),
    session: withEnd(given.session),
    client,
    environment,
    warrants: given.warrants.map(withEnd),
    operations: [diskUsage],
  } as unknown as Context;
}

describe('host.disk_usage contract v1', () => {
  for (const expected of fixture.cases) {
    it(expected.name, () => {
      const decision = decide(expected.request, contextOf({ ...fixture.given, ...expected.given }));
      assert.equal(decision.allowed ? 'allowed' : decision.answer.status, expected.status);
      assert.equal(decision.allowed, expected.callsTarget);
    });
  }

  for (const { name, value, valid } of fixture.results) {
    it(`result: ${name}`, () => {
      assert.equal(diskUsage.checkResult({ mount: '/' }, value) !== null, valid);
    });
  }
});
