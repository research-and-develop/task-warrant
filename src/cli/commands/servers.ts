import { targetSchema } from '../../core/policy/request.ts';
import type { Answers } from '../../core/operator/desk.ts';
import type { ServerAnswer } from '../../core/servers/asked.ts';
import { NEVER } from '../../core/servers/ends.ts';
import { type Destination, destinationOf, destinationText, type ServerFacts, type ServerLogin } from '../../core/servers/server.ts';
import { askServers, type FarDesk, type Unanswered } from '../../link/index.ts';
import { systemClock } from '../clock.ts';
import type { CliCommand, CommandCall } from '../command.ts';
import { EXIT, type ExitCode } from '../exit-code.ts';
import { jsonLine } from '../json-line.ts';
import { dataFolder, dataOption, flag, UsageProblem } from '../options.ts';
import { missingText } from '../missing-text.ts';
import { ownCommand } from '../own-command.ts';
import { answerTo, LEFT, type Session, Stopped, stopped, withPerson } from '../person.ts';
import { confirmSeen, lookAt, type Seen } from '../server-look.ts';
import { proveLogin, showBlock, showLine } from '../server-login.ts';
import { connectAsOperator, WHY } from '../service.ts';
import { mustBeReady, signIn } from '../signing-in.ts';
import type { Terminal } from '../terminal.ts';

type Action = (call: CommandCall, name: string, to: Destination | null) => Promise<ExitCode>;
type Done = Extract<ServerAnswer, { readonly status: 'done' }>;

/** Public: contracts/v1/service.md. */
export const servers: CliCommand = {
  name: 'servers',
  summary: 'list your servers while unlocked, or add and change them',
  takes: '[add|change|check|remove <name> [<user>@<address>[:<port>]]]',
  options: { 'new-user': { type: 'boolean' }, json: { type: 'boolean' }, ...dataOption },
  run(call) {
    const { args: [action, name, to, ...more], options } = call;
    const isNewUser = flag(options, 'new-user');
    if (action !== undefined && flag(options, 'json')) throw new UsageProblem('--json is for the list');
    if (action === undefined) {
      if (isNewUser) throw new UsageProblem('--new-user goes with "servers add"');
      return list(call);
    }
    const run = Object.hasOwn(ACTIONS, action) ? ACTIONS[action] : undefined;
    if (run === undefined) throw new UsageProblem('say what to do: add, change, check or remove. Without that it lists your servers');
    if (!targetSchema.parse(name).ok || name === undefined) throw new UsageProblem('give it a name of small letters, digits, "." and "-", such as web-01');
    if (more.length > 0 || (to !== undefined && action !== 'add' && action !== 'change')) throw new UsageProblem('that is too much');
    const destination = to === undefined ? null : destinationOf(to);
    if (to !== undefined && destination === null) throw new UsageProblem('say where it is as <user>@<address> or <user>@<address>:<port>, such as deploy@203.0.113.5');
    if (isNewUser && (action !== 'add' || destination === null || destination.user === 'root')) throw new UsageProblem('--new-user goes with "servers add <name> <user>@<address>", for a user that isn\'t root');
    return run(call, name, destination);
  },
};

async function list(call: CommandCall): Promise<ExitCode> {
  const { io, options } = call;
  const asked = await askServers(connectAsOperator(dataFolder(options)), systemClock);
  const why = !asked.ok ? WHY[asked.reason] : asked.answer.status === 'locked' ? 'locked, so nobody can read them. "twarrant unlock" opens them' : null;
  if (!asked.ok || asked.answer.status === 'locked') {
    io.err(`twarrant servers: ${why ?? ''}`);
    return EXIT.failed;
  }
  const all = asked.answer.servers;
  if (flag(options, 'json')) for (const one of all) io.out(jsonLine(one));
  else if (all.length === 0) for (const line of ['no server yet. Add one:', '', `   ${ownCommand(call, 'servers add web-01 <user>@<address>')}`, '']) io.out(line);
  else for (const line of tableOf(all)) io.out(line);
  return EXIT.ok;
}

const untilText = (ends: string | null): string => (ends === null ? ' (no end said)' : ends === NEVER ? '' : ` (until ${ends})`);

function tableOf(all: readonly ServerFacts[]): readonly string[] {
  const where = ({ login }: ServerFacts): string => (login === null ? 'no login' : destinationText(login));
  const [names, places] = [Math.max(...all.map(({ name }) => name.length)), Math.max(...all.map((one) => where(one).length))];
  return all.map((one) => `${one.name.padEnd(names)}  ${where(one).padEnd(places)}  ${[...(one.login?.is_old === true ? ['OLD ENCRYPTION'] : []), one.secrets.map((secret) => `${secret}${untilText(one.ends[secret] ?? null)}`).join(', ') || 'no secrets'].join('  ')}`);
}

const add: Action = (call, name, to) =>
  withPerson('twarrant servers', call, async (session) => {
    const { terminal, summary } = session;
    mustBeReady(summary);
    const seen = to === null ? null : await lookAt(session, call, to);
    if (seen !== null) await confirmSeen(terminal, seen);
    const login = to === null || seen === null ? null : loginOf(to, seen);
    const { desk, signed } = await signIn(session, 'servers');
    const { line, missing } = await added(session, desk, name, login);
    if (login !== null && line !== null) {
      if (flag(call.options, 'new-user')) showBlock(terminal, line, login);
      else showLine(terminal, line, login);
      if ((await terminal.ask('Enter tries the login, Ctrl+C leaves that for later: ')) === null || !(await proveLogin(session, desk, name, null))) throw notProved(call, name);
    }
    return [
      `${name} is ${login === null ? 'added. Scripts for it run on this computer, and can\'t log in anywhere with it' : 'ready'}.${signed.session === 'open' ? ' Your agents can use it now.' : ''}`,
      ...(signed.session === 'open' ? [] : ['Nothing is unlocked now. For your agents:', '', `   ${ownCommand(call, 'unlock')}`, '']),
      ...missingText(call, missing, name),
    ];
  });

/** Asks once more when the vault can't be read: all that was in it is lost then. */
async function added(session: Session, desk: FarDesk, name: string, login: ServerLogin | null): Promise<Done> {
  const answer = await desk.ask('server', { do: 'add', name, login, anew: false });
  if (answer.status === 'exists') throw new Stopped(`there is a server ${name} already. "twarrant servers change ${name}" gives it another address or identity. ${LEFT}`);
  if (answer.status !== 'vault_damaged') return done(answer);
  await answerTo(session.terminal, 'The file with your servers and secrets is DAMAGED or gone. Do you have a copy of the folder "vault"? Then stop here and put it back. Enter begins a new one, with only this server in it: ');
  return done(await desk.ask('server', { do: 'add', name, login, anew: true }));
}

const change: Action = (call, name, given) =>
  withPerson('twarrant servers', call, async (session) => {
    const { terminal } = session;
    const { desk } = await signIn(session, 'servers');
    const { facts } = await looked(desk, name);
    const to = given ?? facts.login;
    if (to === null) throw new Stopped(`${name} is only a name. Say where it is: twarrant servers change ${name} <user>@<address>. ${LEFT}`);
    if (facts.login !== null && destinationText(to) !== destinationText(facts.login)) terminal.say(`${destinationText(facts.login)} becomes ${destinationText(to)}.`);
    const seen = await lookAt(session, call, to);
    await confirmSeen(terminal, seen, facts.login?.identity ?? null);
    const login = loginOf(to, seen);
    const { line } = done(await desk.ask('server', { do: 'change', name, login }));
    if (!(await proveLogin(session, desk, name, helpFor(terminal, line, login)))) throw notProved(call, name);
    return `${name} is ready. Its key and its secrets are the same as before.`;
  });

const check: Action = (call, name) =>
  withPerson('twarrant servers', call, async (session) => {
    const { desk } = await signIn(session, 'servers');
    const { facts, line } = await looked(desk, name);
    if (facts.login === null) throw new Stopped(`${name} is only a name, so there is no login to try`);
    if (!(await proveLogin(session, desk, name, helpFor(session.terminal, line, facts.login)))) throw notProved(call, name);
    return `${name} is ready.`;
  });

const remove: Action = (call, name) =>
  withPerson('twarrant servers', call, async (session) => {
    const { terminal } = session;
    const { desk } = await signIn(session, 'servers');
    const { facts } = await looked(desk, name);
    await answerTo(terminal, `This forgets ${name}${facts.secrets.length === 0 ? '' : ` and its secrets (${facts.secrets.join(', ')})`}, and stops what runs there. Enter goes on, Ctrl+C leaves it: `);
    const { line } = done(await desk.ask('server', { do: 'remove', name }));
    if (line === null || facts.login === null) return `${name} is removed.`;
    return [`${name} is removed. Now take this line off the server, from ~/.ssh/authorized_keys of ${facts.login.user}:`, '', `   ${line}`, ''];
  });

const loginOf = ({ user, address, port }: Destination, { identity, isOld }: Seen): ServerLogin => ({ user, address, port, identity, is_old: isOld });

const helpFor = (terminal: Terminal, line: string | null, login: ServerLogin): (() => void) => () => {
  if (line !== null) showLine(terminal, line, login);
};

/** It was kept, so this isn't the usual "nothing was changed". */
const notProved = (call: CommandCall, name: string): Stopped => new Stopped(`${name} is kept, but its login was not proved. To try it again: ${ownCommand(call, `servers check ${name}`)}`);

async function looked(desk: FarDesk, name: string): Promise<Extract<ServerAnswer, { readonly status: 'server' }>> {
  const answer = await desk.ask('server', { do: 'look', name });
  if (answer.status === 'unknown') throw new Stopped(`there is no server ${name}. "twarrant servers" lists them while unlocked. ${LEFT}`);
  if (answer.status !== 'server') throw stopped(answer.status);
  return answer;
}

function done(answer: Answers['server'] | Unanswered): Done {
  if (answer.status !== 'done') throw stopped(answer.status);
  return answer;
}

const ACTIONS: Readonly<Record<string, Action>> = { add, change, check, remove };
