/** `twarrantd` as a child process with a data folder of its own, and the commands that go with it. */
import assert from 'node:assert/strict';
import { type ChildProcess, spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { TestContext } from 'node:test';

import { commandUnderTest, emptyEnvironment, type Outcome, runOnce, serviceUnderTest } from './executable.ts';
import { type McpProcess, startMcp } from './mcp-process.ts';
import { Person } from './person.ts';

export interface ServiceProcess {
  readonly child: ChildProcess;
  /** Resolves with what it said when it listens or has ended. */
  readonly ready: Promise<string>;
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
  /** A service that serves, with a session for these agents. The first time, the sign-in is set up too. */
  openFor(...clients: string[]): Promise<ServiceProcess>;
  agent(client: string): McpProcess;
}

/** Everything started in here ends with the test, and then its folder goes. */
export function place(t: Pick<TestContext, 'after'>, ...clients: string[]): Place {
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
    const service = startService(folder);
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
      assert.match(await service.ready, /serving the demo/);
      if (person.secret === '') await person.setsUp();
      await person.unlocks(...agents);
      return service;
    },
    agent(client) {
      const agent = startMcp({ args: ['--client', client, '--data', folder] });
      running.push(agent);
      return agent;
    },
  };
}

function startService(folder: string): ServiceProcess {
  const [executable, ...first] = serviceUnderTest();
  const child = spawn(executable, [...first, '--environment', 'demo', '--data', folder], { cwd: tmpdir(), env: emptyEnvironment(), stdio: ['ignore', 'pipe', 'pipe'] });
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
  return { child, ready, ended };
}
