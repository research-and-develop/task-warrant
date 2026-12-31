/** `twarrantd` as a child process with a data folder of its own, and the commands that go with it. */
import assert from 'node:assert/strict';
import { type ChildProcess, spawn } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { TestContext } from 'node:test';

import { commandUnderTest, emptyEnvironment, type Outcome, runOnce, serviceUnderTest } from './executable.ts';
import { type McpProcess, startMcp } from './mcp-process.ts';
import { Person } from './person.ts';

/** Real ones, that say the same as those of `twarrant mcp` without a service. */
export const SCRIPTS = path.join(import.meta.dirname, '..', '..', 'fixtures', 'v1', 'scripts');

export interface ServiceProcess {
  readonly child: ChildProcess;
  /** Resolves with what it said when it listens or has ended. */
  readonly ready: Promise<string>;
  /** Waits for a line that begins so, and gives all that was said until then. */
  says(label: string): Promise<string>;
  readonly ended: Promise<{ readonly code: number | null; readonly signal: string | null; readonly output: string }>;
}

export interface Place {
  readonly folder: string;
  /** Runs `twarrant` with this folder. */
  twarrant(...args: string[]): Outcome;
  /** The same with another folder. */
  at(other: string): (...args: string[]) => Outcome;
  service(): ServiceProcess;
  readonly person: Person;
  /** A service that serves, with a session for these agents. The first time, the sign-in is set up too, `SCRIPTS` are trusted, and there is `web-01`. */
  openFor(...clients: string[]): Promise<ServiceProcess>;
  /** What the contract of the jobs begins with: `db-01` too, and a secret for both. */
  completes(): Promise<void>;
  agent(client: string): McpProcess;
}

/** Everything started in here ends with the test, and then its folder goes. */
export const place = (t: Pick<TestContext, 'after'>, ...clients: string[]): Place => placeWithPage(t, 'none', ...clients);

/** A port, or `none`. `0` is any free one: the usual one may be in use by the owner's own service. */
export function placeWithPage(t: Pick<TestContext, 'after'>, pagePort: string, ...clients: string[]): Place {
  const outer = mkdtempSync(path.join(tmpdir(), 'tw-'));
  const folder = path.join(outer, 'data');
  const running: { readonly child: ChildProcess; readonly ended: Promise<unknown> }[] = [];
  const at = (data: string) => (...args: string[]) => runOnce(commandUnderTest(), [...args, '--data', data]);
  const twarrant = at(folder);
  t.after(async () => {
    for (const { child } of running) child.kill('SIGKILL');
    await Promise.allSettled(running.map(({ ended }) => ended));
    rmSync(outer, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  });
  for (const client of clients) assert.equal(twarrant('clients', 'add', client).exitCode, 0);
  const person = new Person(folder, (typing) => void running.push(typing));
  const serve = () => {
    const service = startService(folder, pagePort);
    running.push(service);
    return service;
  };
  return {
    folder,
    at,
    twarrant,
    person,
    service: serve,
    async openFor(...agents) {
      const service = serve();
      assert.match(await service.ready, /serving, locked/);
      if (person.secret === '') {
        await person.setsUp();
        await person.trusts(SCRIPTS, readdirSync(SCRIPTS).length);
        // Only a name: the scripts run on this computer.
        await person.adds('web-01');
      }
      await person.unlocks(...agents);
      return service;
    },
    async completes() {
      await person.adds('db-01');
      await person.gives('DB_PASSWORD', 'synthetic-password', 'web-01', 'db-01');
    },
    agent(client) {
      const agent = startMcp({ args: ['--client', client, '--data', folder] });
      running.push(agent);
      return agent;
    },
  };
}

function startService(folder: string, pagePort: string): ServiceProcess {
  const [executable, ...first] = serviceUnderTest();
  const child = spawn(executable, [...first, '--page-port', pagePort, '--data', folder], { cwd: tmpdir(), env: emptyEnvironment(), stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  const { promise: ready, resolve } = Promise.withResolvers<string>();
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding('utf8').on('data', (text: string) => {
      output += text;
      resolve(output);
    });
  }
  const ended = new Promise<Awaited<ServiceProcess['ended']>>((done) => {
    child.once('close', (code, signal) => {
      resolve(output);
      done({ code, signal, output });
    });
  });
  const says = async (label: string) => {
    const giveUp = performance.now() + 10_000;
    while (!new RegExp(`^ *${label}.*\n`, 'm').test(output)) {
      assert.ok(performance.now() < giveUp, `never "${label}":\n${output}`);
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    return output;
  };
  return { child, ready, says, ended };
}
