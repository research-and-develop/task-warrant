/** Runs the cases of contracts/v1/jobs.md against anything that can answer a call. */
import assert from 'node:assert/strict';

import { assertMatches, fill, isObject, type Json, type JsonObject, readFixture, type Saved } from './matching.ts';

export type Call = 'operations' | 'plan' | 'run' | 'status' | 'cancel';
export type Ask = (call: Call, input: Json) => Promise<JsonObject>;

interface Step {
  readonly call: Call;
  readonly input: Json;
  readonly expect: JsonObject;
  readonly partial?: true;
  readonly until?: true;
  readonly save?: Readonly<Record<string, string>>;
}
interface JobsCase {
  readonly name: string;
  readonly never?: readonly string[];
  readonly steps: readonly Step[];
}

const UNTIL_MS = 5_000;

export const jobsCases = (): readonly JobsCase[] => readFixture<{ readonly cases: readonly JobsCase[] }>('jobs').cases;

export async function runJobsCase({ steps, never = [] }: JobsCase, ask: Ask): Promise<void> {
  const saved: Saved = new Map();
  const answers: string[] = [];
  for (const step of steps) answers.push(JSON.stringify(await perform(step, ask, saved)));
  assert.deepEqual(never.filter((text) => answers.join('\n').includes(text)), []);
}

async function perform(step: Step, ask: Ask, saved: Saved): Promise<JsonObject> {
  const expected = fill(step.expect, saved);
  const input = fill(step.input, saved);
  const giveUp = performance.now() + UNTIL_MS;
  let answer = await ask(step.call, input);
  while (step.until === true && isObject(expected) && answer['status'] !== expected['status'] && performance.now() < giveUp) {
    await new Promise((resolve) => setTimeout(resolve, 1));
    answer = await ask(step.call, input);
  }
  const compared = step.partial === true ? Object.fromEntries(Object.entries(answer).filter(([key]) => key in step.expect)) : answer;
  assertMatches(compared, expected, step.call);
  for (const [name, field] of Object.entries(step.save ?? {})) saved.set(name, answer[field] ?? assert.fail(`no field ${field}`));
  return answer;
}
