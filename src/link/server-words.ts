/** What is said about servers, checked at both ends. The service checks again what it keeps. */
import type { AskedServer, ServerAnswer } from '../core/servers/asked.ts';
import { ADDRESS, IDENTITY, MAX_PORT, MAX_SERVERS, type ServerFacts, type ServerLogin, USER } from '../core/servers/server.ts';
import { targetSchema } from '../core/policy/request.ts';
import { copy } from './backup-words.ts';
import { choice, dictionary, integer, list, literal, object, oneOf, orNull, type Schema, string } from '../kit/schema/index.ts';

const text = (maxLength: number) => string({ maxLength, pattern: '^[^]*$', description: 'a text' });
const flag: Schema<boolean> = { jsonSchema: { type: 'boolean' }, parse: (value, path) => (value === true ? literal(true) : literal(false)).parse(value, path) };

const login: Schema<ServerLogin> = object({
  user: string({ maxLength: 32, pattern: USER.source, description: 'the name of a user' }),
  address: string({ maxLength: 253, pattern: ADDRESS.source, description: 'an address' }),
  port: integer({ min: 1, max: MAX_PORT }),
  identity: string({ maxLength: 8_100, pattern: IDENTITY.source, description: 'the key of a server' }),
  is_old: flag,
});
const names = list(text(100), { maxItems: 100 });
export const serverFacts: Schema<ServerFacts> = object({ name: targetSchema, login: orNull(login), secrets: names, ends: dictionary(orNull(text(10))) });

export const askedServer: Schema<AskedServer> = choice<AskedServer>('do', {
  add: object({ do: literal('add'), name: targetSchema, login: orNull(login), anew: flag }),
  look: object({ do: literal('look'), name: targetSchema }),
  change: object({ do: literal('change'), name: targetSchema, login }),
  try: object({ do: literal('try'), name: targetSchema }),
  remove: object({ do: literal('remove'), name: targetSchema }),
  // Whether it is good is said by the service, in a way that the person understands.
  secret: object({ do: literal('secret'), name: text(100), value: orNull(text(10_000)), ends: orNull(text(10)), servers: list(targetSchema, { maxItems: MAX_SERVERS }) }),
  ends: object({ do: literal('ends'), name: text(100), ends: text(10), servers: list(targetSchema, { maxItems: MAX_SERVERS }) }),
});

type With<S extends ServerAnswer['status']> = Extract<ServerAnswer, { readonly status: S }>;
const done: Schema<With<'done'>> = object({ status: literal('done'), line: orNull(text(1_000)), missing: names, copy: orNull(copy) });
const server: Schema<With<'server'>> = object({ status: literal('server'), line: orNull(text(1_000)), facts: serverFacts });
const tried: Schema<With<'tried'>> = object({ status: literal('tried'), result: oneOf('ready', 'refused', 'other_identity', 'old_exchange', 'unreachable', 'failed'), said: text(1_000), is_new: flag, copy: orNull(copy) });
export const serverAnswers = { done, server, tried };
