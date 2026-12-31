/** What the page may ask of the sign-in, and nothing else of the service. */
import { computerName } from '../local/index.ts';
import { type Call, type Calls, NotUnderstood, openPage, type Page } from '../page/index.ts';
import { object, record, type Schema, string } from '../kit/schema/index.ts';
import { madeSchema, PageSignIn, type SignIn, type SignInParts, usedSchema } from '../sign-in/index.ts';
import type { DeskParts } from './desk.ts';

const ticket = string({ maxLength: 43, pattern: '^[A-Za-z0-9_-]{43}$', description: 'a ticket' });
const text = (maxLength: number) => string({ maxLength, pattern: '^[^]*$', description: 'a text' });

const withKey = object({ key: string({ maxLength: 22, pattern: '^[A-Za-z0-9_-]{22}$', description: 'the key in the link' }) });
const withCode = object({ ticket, words: text(100), password: text(1_024), code: text(100) });
const withPasskey = object({ ticket, words: text(100), password: text(1_024), passkey: usedSchema });
const ticketOnly = object({ ticket });
const withMade = object({ ticket, made: madeSchema });
const withUsed = object({ ticket, used: usedSchema });

const call = <T>(schema: Schema<T>, run: (input: T) => Promise<object>): Call => async (body) => {
  const parsed = schema.parse(body);
  if (!parsed.ok) throw new NotUnderstood();
  return run(parsed.value);
};

export const pageCalls = (signIn: PageSignIn): Calls => new Map<string, Call>([
  ['/open', call(withKey, async ({ key }) => signIn.open(key))],
  ['/answer', async (body) => {
    const said = record().parse(body);
    const isPasskey = said.ok && Object.hasOwn(said.value, 'passkey');
    return isPasskey ? call(withPasskey, (it) => signIn.answer(it.ticket, it.password, it.passkey, it.words))(body) : call(withCode, (it) => signIn.answer(it.ticket, it.password, it.code, it.words))(body);
  }],
  ['/next', call(ticketOnly, (it) => signIn.next(it.ticket))],
  ['/made', call(withMade, (it) => signIn.made(it.ticket, it.made))],
  ['/used', call(withUsed, (it) => signIn.used(it.ticket, it.used))],
]);

export interface PageHost {
  readonly port: number;
  scripts(): ReadonlyMap<string, string>;
}

export interface Site {
  readonly page: Page;
  readonly desk: NonNullable<DeskParts['page']>;
}

/** Without a page the terminal still works. */
export async function startPage(host: PageHost, signIn: SignIn, clock: SignInParts['clock']): Promise<Site | { readonly why: string }> {
  let atPage: PageSignIn | null = null;
  const page = await openPage({
    port: host.port,
    scripts: host.scripts(),
    calls: (origin) => pageCalls(atPage = new PageSignIn({ signIn, clock, origin })),
  });
  if ('why' in page) return page;
  if (atPage === null) return { why: 'unknown reason' };
  // Every passkey here is for "localhost", so its name has to say of which computer.
  return { page, desk: { address: page.address, signIn: atPage, label: (name) => `TaskWarrant on ${computerName()} (${name})` } };
}

/** The usual port, and in WSL the next one: Windows and WSL could both take the same, and neither would notice. */
export const PAGE_PORT = 27_613;
export const PAGE_PORT_WSL = 27_614;
