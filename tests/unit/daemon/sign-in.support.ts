/** The commands that need a person, against `twarrantd` in this process. */
import assert from 'node:assert/strict';

import type { CliProcess } from '../../../src/cli/command.ts';
import { main } from '../../../src/cli/main.ts';
import type { DataFolder } from '../../../src/local/index.ts';
import { appCode, stepAt } from '../../../src/sign-in/index.ts';
import { bufferIo, printing } from '../cli/buffer-io.ts';
import { scriptedPerson } from '../cli/scripted-person.ts';
import { madeUp, setUp, start } from './support.ts';

export const PASSWORD = 'correct horse battery staple';
type Script = Parameters<typeof scriptedPerson>[0];

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const bytesOf = (secret: string) => {
  const bits = [...secret].map((letter) => LETTERS.indexOf(letter).toString(2).padStart(5, '0')).join('');
  return Uint8Array.from({ length: bits.length / 8 }, (_, at) => Number.parseInt(bits.slice(8 * at, 8 * at + 8), 2));
};

export class Operator {
  readonly folder: DataFolder;
  password = PASSWORD;
  secret = new Uint8Array() as Uint8Array;
  /** For commands that run a script of their own. */
  runScript: CliProcess['runScript'] | null = null;
  recovery: string[] = [];

  constructor(folder: DataFolder) {
    this.folder = folder;
  }

  async runs(args: readonly string[], script: Script, size?: { readonly rows: number; readonly columns: number }) {
    const person = scriptedPerson(script, size);
    const io = bufferIo();
    const exitCode = await main([...args, '--data', this.folder.path], { ...printing(io), ...(this.runScript === null ? {} : { runScript: this.runScript }), terminal: person.open });
    assert.deepEqual(person.state, { isOpen: false, isAside: false, hadMore: false }, 'the terminal is given back');
    return { exitCode, out: io.stdout.join('\n'), err: io.stderr.join('\n'), seen: person.seen.join('\n'), left: person.left.length };
  }

  /** Tests take recovery codes, so that they need not wait for the next one of the app. */
  signIn = (): Script => [[/^Password: $/, this.password], [/recovery code: $/, () => this.recovery.pop() ?? assert.fail('no code left')]];

  /** The two questions at the end of a setup and of a new factor. */
  factor(seen: () => string): Script {
    return [
      [/app shows now/, () => {
        this.secret = bytesOf((/(?:[A-Z2-7]{4} ){7}[A-Z2-7]{4}/.exec(seen())?.[0] ?? '').replaceAll(' ', ''));
        return appCode(this.secret, stepAt(Date.now()));
      }],
      [/type one of them/, () => {
        this.recovery = seen().match(/[A-Z2-7]{4}(?:-[A-Z2-7]{4}){3}/g) ?? [];
        return this.recovery[0] ?? '';
      }],
    ];
  }

  /** Runs with a person who takes over a new factor at the end. */
  async takesFactor(args: readonly string[], before: Script, size?: { readonly rows: number; readonly columns: number }) {
    const person: { seen: readonly string[] } = { seen: [] };
    const script = [...before, ...this.factor(() => person.seen.join('\n'))];
    const scripted = scriptedPerson(script, size);
    person.seen = scripted.seen;
    const io = bufferIo();
    const exitCode = await main([...args, '--data', this.folder.path], { ...printing(io), terminal: scripted.open });
    return { exitCode, out: io.stdout.join('\n'), err: io.stderr.join('\n'), seen: scripted.seen.join('\n'), kept: scripted.kept.join('\n') };
  }

  setsUp = () => this.takesFactor(['setup'], [[/^New password/, this.password], [/again/, this.password]]);

  unlocks = (...args: string[]) => this.runs(['unlock', ...args], [...this.signIn(), [/Enter opens it/, '']]);
}

/** A locked service, a sign-in that is set up, and keys for these. */
export const atWork = (t: Parameters<typeof start>[0], ...clients: string[]) => atWorkWith(t, clients, madeUp);

/** The same with something else behind the service. */
export async function atWorkWith(t: Parameters<typeof start>[0], clients: readonly string[], ...how: [create: Parameters<typeof start>[2], runScript?: Parameters<typeof start>[3]]) {
  const folder = setUp(...clients);
  const service = await start(t, folder, ...how);
  const operator = new Operator(folder);
  const { exitCode, err } = await operator.setsUp();
  assert.equal(exitCode, 0, err);
  return { folder, operator, service };
}
