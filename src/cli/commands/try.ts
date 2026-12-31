import { randomUUID } from 'node:crypto';

import { type ArgumentValues, argumentsOf } from '../../core/scripts/arguments.ts';
import type { NotStarted, ScriptRun } from '../../core/scripts/ended.ts';
import type { Header } from '../../core/scripts/header.ts';
import type { Script } from '../../core/scripts/script.ts';
import { targetSchema } from '../../core/policy/request.ts';
import { madeUpSecrets } from '../../demo/index.ts';
import { findFolder, runsIn } from '../../local/index.ts';
import { systemClock } from '../clock.ts';
import type { CliCommand, CommandCall } from '../command.ts';
import { counted } from '../count-text.ts';
import { EXIT, type ExitCode } from '../exit-code.ts';
import { dataFolder, dataOption, textOption, UsageProblem } from '../options.ts';
import { trustedNow } from '../reviewed.ts';
import { argumentText } from '../script-text.ts';

/**
 * Public: contracts/v1/scripts.md. Needs no service and no sign-in: it gives nothing that the account
 * doesn't have. Real secrets must never come here.
 */
export const tryScript: CliCommand = {
  name: 'try',
  summary: 'run a trusted script, with made-up secrets',
  takes: '<script> [<argument>=<value>...]',
  options: { target: { type: 'string' }, ...dataOption },
  async run(call) {
    const { args: [name, ...given], options, io } = call;
    if (name === undefined) throw new UsageProblem('say which script. "twarrant scripts" lists those that are trusted');
    const target = targetSchema.parse(textOption(options, 'target') ?? 'example');
    if (!target.ok) throw new UsageProblem(`--target must be ${target.problems[0]?.expected ?? 'a name'}`);
    const data = dataFolder(options);
    const script = trustedScript(name, data);
    if (typeof script === 'string') {
      io.err(`twarrant try: ${script}`);
      return EXIT.failed;
    }
    const order = { script, target: target.value, args: valuesOf(script.header, given), secretOf: madeUpSecrets(randomUUID), loginTo: () => null };
    const { minutes, secrets } = script.header;
    io.err(`${name} on ${order.target}, with ${secrets.length === 0 ? 'no secrets' : `made-up secrets: ${secrets.join(', ')}`}. It has ${counted(minutes, 'minute')}, and Ctrl+C stops it.`);
    const folder = findFolder(data);
    if (folder === null) return EXIT.failed;
    const began = systemClock.now();
    const ran = await call.runScript(order, runsIn(folder), call.interrupted());
    return show(call, script.header, ran, systemClock.now() - began);
  },
};

/** Or why it can't run. */
function trustedScript(name: string, data: string | undefined): Script | string {
  const all = trustedNow(data);
  if (all === null) return 'the list of trusted scripts is damaged, so none is trusted. Trust them again: twarrant trust <folder>';
  const found = all.find(({ entry }) => entry.name === name);
  if (found === undefined) return 'no script of this name is trusted. "twarrant scripts" lists those that are, and "twarrant trust <file>" adds one';
  return found.script ?? 'the copy that you trusted is gone or was changed, so it doesn\'t run. Trust it again: twarrant trust <file>';
}

function valuesOf(header: Header, given: readonly string[]): ArgumentValues {
  const values = new Map<string, string | number>();
  for (const one of given) {
    const at = one.indexOf('=');
    const [name, value] = [one.slice(0, at), one.slice(at + 1)];
    const argument = at < 1 ? undefined : header.args.find((other) => other.name === name);
    if (argument === undefined) throw new UsageProblem(`${header.name} takes ${taken(header)}`);
    if (values.has(name)) throw new UsageProblem(`${name} is given twice`);
    values.set(name, argument.kind === 'number' && /^\d{1,15}$/.test(value) ? Number(value) : value);
  }
  const checked = argumentsOf(header).parse(Object.fromEntries(values));
  if (!checked.ok) throw new UsageProblem(checked.problems.map(({ path, expected }) => `${path}: expected ${expected}`).join('; '));
  return checked.value;
}

const taken = ({ args }: Header): string => (args.length === 0 ? 'no arguments' : `these, each as <argument>=<value>: ${args.map(argumentText).join('; ')}`);

const WHY: Readonly<Record<NotStarted, string>> = {
  copy_damaged: 'the copy that you trusted is gone or was changed. Trust it again: twarrant trust <file>',
  no_secret: 'there is no value for one of its secrets',
  no_login: 'it logs in to a server, and here it gets only made-up values. An agent can run it: add the server with "twarrant servers add", and unlock',
  no_program: 'the program that its first line names is not installed, or not in PATH. For bash and sh on Windows that is Git for Windows',
  no_folder: 'the folder for it can\'t be made. Is the disk full? The path of the data folder must not be very long, nor have a ":" on Linux',
  no_stop: 'this computer doesn\'t let TaskWarrant stop everything that a script starts, so none is started. On Windows it needs a PowerShell that may load code, and a data folder without letters that are foreign to the language of Windows. On Linux it needs /proc. macOS doesn\'t work yet',
};

/** What the script printed goes where its own would go, and what we say about it beside it. */
function show({ io }: CommandCall, header: Header, ran: ScriptRun, ms: number): ExitCode {
  if (ran.ended === 'not_started') {
    io.err(`twarrant try: not started: ${WHY[ran.why]}`);
    return EXIT.failed;
  }
  for (const line of linesOf(ran.output)) io.out(line);
  for (const line of linesOf(ran.errors)) io.err(line);
  const how = {
    by_itself: ran.exitCode === null ? 'was ended from outside' : `ended with exit code ${ran.exitCode}`,
    stopped: 'was stopped',
    timed_out: `was stopped after ${counted(header.minutes, 'minute')}. A script can say that it needs more: "minutes: 15"`,
    too_much_output: 'was stopped, because it printed more than 1 MiB',
  }[ran.ended];
  io.err(`${header.name} ${how}. It took ${(ms / 1000).toFixed(1)} s.`);
  if (!ran.isAllGone) io.err('WARNING: something that it started may still be running.');
  if (!ran.isRemoved) io.err('WARNING: its folder could not be removed. What it wrote lies in the folder "runs" beside the keys of TaskWarrant.');
  return ran.ended === 'by_itself' && ran.exitCode === 0 && ran.isAllGone && ran.isRemoved ? EXIT.ok : EXIT.failed;
}

/** Tabs would be shown as their code. */
const linesOf = (text: string): readonly string[] => (text === '' ? [] : text.replace(/\r?\n$/, '').split(/\r?\n/).map((line) => line.replaceAll('\t', '    ')));
