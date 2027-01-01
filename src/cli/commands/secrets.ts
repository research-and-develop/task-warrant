import { NEVER, readEnds } from '../../core/servers/ends.ts';
import { isSecretName } from '../../core/scripts/header.ts';
import { targetSchema } from '../../core/policy/request.ts';
import { MAX_SECRET, MAX_SECRETS, MIN_SECRET, SECRET_VALUE } from '../../core/servers/server.ts';
import type { FarDesk } from '../../link/index.ts';
import type { CliCommand, CommandCall } from '../command.ts';
import { dataFolder, dataOption, UsageProblem } from '../options.ts';
import { answerTo, LEFT, QUESTIONS, Stopped, stopped, tooOften, withPerson } from '../person.ts';
import { trustedNow } from '../reviewed.ts';
import { signIn } from '../signing-in.ts';
import type { Terminal } from '../terminal.ts';
import { dayOf } from '../time-text.ts';

/** Public: contracts/v1/service.md. No value is ever shown, not even this one again. */
export const secrets: CliCommand = {
  name: 'secrets',
  summary: 'give servers a secret for your scripts, or take it away',
  takes: '<set|ends|remove> <NAME> [end] <server>...',
  options: dataOption,
  run(call) {
    const { args: [action, name = '', ...rest] } = call;
    if (action !== 'set' && action !== 'ends' && action !== 'remove') throw new UsageProblem('say what to do: set, ends or remove. "twarrant servers" shows which secrets there are, while unlocked');
    if (!isSecretName(name)) throw new UsageProblem('the name of a secret has capital letters, digits and "_", such as DB_PASSWORD. The value is asked for, and never goes into the command');
    const [until, servers] = action === 'ends' ? [endsOf(rest[0] ?? ''), rest.slice(1)] : [null, rest];
    if (servers.length === 0 || !servers.every((server) => targetSchema.parse(server).ok)) throw new UsageProblem('say for which servers, such as web-01 db-01');
    const all = [...new Set(servers)];
    return withPerson('twarrant secrets', call, async (session) => {
      const { terminal } = session;
      const { desk, signed } = await signIn(session, 'servers');
      await mustBeThere(desk, all, action === 'set' ? null : name);
      if (action === 'set' && !isWanted(call, name)) terminal.say(`No trusted script asks for ${name} so far. Is that how the script writes it?`);
      const value = action === 'set' ? await newValue(terminal, name, all) : null;
      const ends = until ?? (value === null ? null : await askEnds(terminal));
      const { status } = await desk.ask('server', action === 'ends' && until !== null ? { do: 'ends', name, ends: until, servers: all } : { do: 'secret', name, value, ends, servers: all });
      if (status === 'too_many') throw new Stopped(`there is no room for it: a server can have ${MAX_SECRETS} secrets, and all servers together 4 MiB. ${LEFT}`);
      if (status !== 'done') throw stopped(status);
      const where = all.join(', ');
      const end = ends === null ? '' : ends === NEVER ? ' It has no end.' : ` It ends on ${ends}.`;
      if (action === 'ends') return `${name} keeps its value on ${where}.${end}`;
      return action === 'remove' ? `${name} is removed from ${where}.` : `${name} is set for ${where}.${end}${signed.session === 'open' ? ' Your agents\' scripts get it from now on.' : ''}`;
    });
  },
};

/** Before somebody looks for the value. `secret`: they must have this one. */
async function mustBeThere(desk: FarDesk, servers: readonly string[], secret: string | null): Promise<void> {
  for (const name of servers) {
    const answer = await desk.ask('server', { do: 'look', name });
    if (answer.status === 'unknown') throw new Stopped(`there is no server ${name}. "twarrant servers add" adds one. ${LEFT}`);
    if (answer.status !== 'server') throw stopped(answer.status);
    if (secret !== null && !answer.facts.secrets.includes(secret)) throw new Stopped(`${name} has no ${secret}. ${LEFT}`);
  }
}

const today = (): string => dayOf(Date.now());
const BAD_END = { bad: 'Write a day such as 2027-06-30, or 90d for 90 days from now, or never.', past: 'That day is over already.' } as const;

/** In the command itself. */
function endsOf(text: string): string {
  const read = readEnds(text, today());
  if (typeof read === 'string') throw new UsageProblem(`say the end first, and then the servers: twarrant secrets ends DB_PASSWORD 2027-06-30 web-01. ${BAD_END[read]}`);
  return read.ends;
}

/** There is no usual answer: somebody has to say that it never ends. */
async function askEnds(terminal: Terminal): Promise<string> {
  for (let asked = 0; asked < QUESTIONS; asked++) {
    const read = readEnds(await answerTo(terminal, 'Until when does it work? A day such as 2027-06-30, 90d, or never: '), today());
    if (typeof read !== 'string') return read.ends;
    terminal.say(BAD_END[read]);
  }
  throw tooOften();
}

const isWanted = ({ options }: CommandCall, secret: string): boolean => (trustedNow(dataFolder(options)) ?? []).some(({ script }) => script?.header.secrets.includes(secret) === true);

async function newValue(terminal: Terminal, name: string, servers: readonly string[]): Promise<string> {
  for (let asked = 0; asked < QUESTIONS; asked++) {
    const value = await answerTo(terminal, `${name} for ${servers.join(', ')}: `, 'hidden');
    const wrong = (await terminal.hadMore()) ? 'That had several lines. A secret is one line, so nothing of it was taken.' : wrongWith(value);
    if (wrong === null) return value;
    terminal.say(wrong);
  }
  throw tooOften();
}

function wrongWith(value: string): string | null {
  if (value.length < MIN_SECRET) return `That has ${value.length} characters. It needs at least ${MIN_SECRET}, because a shorter one can't be hidden reliably in what a script prints. For a short user name, put the whole login into one secret, such as DB_URL.`;
  if (value.length > MAX_SECRET) return `That is too long. At most ${MAX_SECRET} characters.`;
  return SECRET_VALUE.test(value) ? null : 'That has characters that can\'t be typed.';
}
