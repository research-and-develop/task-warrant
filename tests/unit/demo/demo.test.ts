/** contracts/v1/jobs.md against the demo environment, case by case from the fixture. In-process, with the real clock. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { setTimeout } from 'node:timers/promises';

import type { ClientSide } from '../../../src/core/jobs/client-side.ts';
import { createDemo } from '../../../src/demo/index.ts';
import { isUtcTime } from '../../../src/kit/time/index.ts';

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
interface Step {
  readonly call: keyof ClientSide;
  readonly input: Json;
  readonly expect: { readonly [key: string]: Json };
  readonly partial?: true;
  readonly until?: true;
  readonly save?: Readonly<Record<string, string>>;
}
interface Fixture {
  readonly cases: readonly { readonly name: string; readonly never?: readonly string[]; readonly steps: readonly Step[] }[];
}

const UNTIL_MS = 5_000;
const fixture = JSON.parse(readFileSync(new URL('../../fixtures/v1/jobs.json', import.meta.url), 'utf8')) as Fixture;

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Replaces `{ "$saved": name }` by the saved value. */
function fill(value: Json, saved: ReadonlyMap<string, Json>): Json {
  if (Array.isArray(value)) return value.map((entry) => fill(entry, saved));
  if (!isObject(value)) return value;
  if (typeof value['$saved'] === 'string') return saved.get(value['$saved']) ?? assert.fail(`nothing saved as ${value['$saved']}`);
  return Object.fromEntries(Object.entries(value as { [key: string]: Json }).map(([key, entry]) => [key, fill(entry, saved)]));
}

/** The actual value with each field that satisfies a `$rule` replaced by that rule, so the rest compares exactly. */
function byRule(actual: unknown, expected: unknown): unknown {
  if (isObject(expected) && typeof expected['$rule'] === 'string') return holds(expected['$rule'], actual) ? expected : actual;
  if (isObject(expected) && isObject(actual)) return Object.fromEntries(Object.entries(actual).map(([key, value]) => [key, byRule(value, expected[key])]));
  if (Array.isArray(expected) && Array.isArray(actual)) return actual.map((value, index) => byRule(value, expected[index]));
  return actual;
}

function holds(rule: string, value: unknown): boolean {
  if (rule === 'any') return value !== undefined;
  if (rule === 'id') return typeof value === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(value);
  return rule === 'time' && typeof value === 'string' && isUtcTime(value);
}

async function perform(step: Step, client: ClientSide, saved: Map<string, Json>): Promise<string> {
  const expected = fill(step.expect, saved);
  const input = fill(step.input, saved);
  const giveUp = performance.now() + UNTIL_MS;
  const ask = () => JSON.parse(JSON.stringify(client[step.call](input))) as { [key: string]: Json };
  let answer = ask();
  while (step.until === true && isObject(expected) && answer['status'] !== expected['status'] && performance.now() < giveUp) {
    await setTimeout(1);
    answer = ask();
  }
  const compared = step.partial === true && isObject(expected) ? Object.fromEntries(Object.keys(expected).map((key) => [key, answer[key]])) : answer;
  assert.deepEqual(byRule(compared, expected), expected, step.call);
  for (const [name, field] of Object.entries(step.save ?? {})) saved.set(name, answer[field] ?? assert.fail(`no field ${field}`));
  return JSON.stringify(answer);
}

describe('jobs contract v1, demo environment', () => {
  for (const { name, never = [], steps } of fixture.cases) {
    it(name, async () => {
      const { client, operator } = createDemo();
      const saved = new Map<string, Json>();
      const answers: string[] = [];
      for (const step of steps) answers.push(await perform(step, client, saved));
      assert.deepEqual(never.filter((text) => answers.join('\n').includes(text)), []);
      assert.deepEqual(await operator.lock(), { unconfirmed: 0 });
    });
  }

  it('a lock closes it for good, and everything is in the journal', async () => {
    const { client, operator, journal } = createDemo();
    const plan = client.plan({ operation: 'host.disk_usage', target: 'slow-01', arguments: { mount: '/' } });
    assert.ok(plan.status === 'planned');
    assert.equal(client.run({ plan_id: plan.plan_id }).status, 'running');
    assert.deepEqual(await operator.lock(), { unconfirmed: 0 });
    assert.deepEqual(client.operations({}), { status: 'locked' });
    assert.deepEqual(journal.entries().map(({ type }) => type), ['session-opened', 'job-started', 'session-closed', 'job-ended', 'refused']);
  });
});
