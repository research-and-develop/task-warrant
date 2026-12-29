/** The operator's calls after a sign-in, checked at both ends. Internal, like the rest of the link: both come in one package. */
import { type Answers, type Asked, type DeskCall, MAX_AGENTS, MAX_MINUTES } from '../core/operator/desk.ts';
import { choice, integer, list, literal, object, oneOf, type Schema, string } from '../kit/schema/index.ts';

const text = (maxLength: number) => string({ maxLength, pattern: '^[^]*$', description: 'a text' });
const [secretText, codeText] = [text(1_024), text(100)];
const names = (maxItems: number) => list(string({ maxLength: 32, pattern: '^[a-z0-9-]+$', description: 'an agent' }), { maxItems });
const word = text(100);
const count = integer({ min: 0 });
const nothing = object({});
const orElse = <T, const W extends string>(schema: Schema<T>, words: Schema<W>): Schema<T | W> => ({
  jsonSchema: { anyOf: [schema.jsonSchema, words.jsonSchema] },
  parse: (value, path) => (typeof value === 'string' ? words.parse(value, path) : schema.parse(value, path)),
});
const minutes: Schema<number | null> = {
  jsonSchema: {},
  parse: (value, path) => (value === null ? literal(null).parse(value, path) : integer({ min: 1, max: MAX_MINUTES }).parse(value, path)),
};

export const deskInputs: { readonly [C in DeskCall]: Schema<Asked[C]> } = {
  sign_in: object({ purpose: oneOf('unlock', 'password', 'second-factor'), password: secretText, code: codeText }),
  offer: object({ who: orElse(names(MAX_AGENTS), oneOf('last', 'all')), minutes }),
  open: nothing,
  set_up: object({ password: secretText }),
  new_factor: nothing,
  confirm_app: object({ code: codeText }),
  confirm_recovery: object({ code: codeText }),
  factor_off: nothing,
  password: object({ password: secretText }),
};

/** One schema for each of these words, for answers that say nothing else. */
const only = <const S extends string>(...words: readonly S[]): Readonly<Record<string, Schema<{ readonly status: S }>>> =>
  Object.fromEntries(words.map((status) => [status, object({ status: literal(status) })]));

const offer = object({
  status: literal('offer'), environment: word, agents: names(MAX_AGENTS), added: names(MAX_AGENTS), closed: names(MAX_AGENTS), fresh: names(MAX_AGENTS), more: count,
  allows: list(object({ operation: word, targets: list(word, { maxItems: 10_000 }) }), { maxItems: 1_000 }),
  until: word, running: count,
});
const secret = object({ status: literal('secret'), secret: word });

export const deskAnswers: { readonly [C in DeskCall]: Schema<Answers[C]> } = {
  sign_in: choice<Answers['sign_in']>('status', {
    signed_in: object({
      status: literal('signed_in'), factor: oneOf('code', 'recovery_code', 'none'),
      recovery_left: count, wrong_passwords: count, wrong_codes: count, session: oneOf('open', 'locked'), running: count,
    }),
    paused: object({ status: literal('paused'), until: word }),
    ...only('wrong', 'interrupted', 'not_saved', 'not_set_up', 'damaged'),
  }),
  offer: choice<Answers['offer']>('status', { offer, no_key: object({ status: literal('no_key'), agents: names(MAX_AGENTS) }), ...only('too_many_agents', 'over') }),
  open: choice<Answers['open']>('status', only('open', 'not_recorded', 'over')),
  set_up: choice<Answers['set_up']>('status', { secret, ...only('exists', 'damaged', 'bad_password') }),
  new_factor: choice<Answers['new_factor']>('status', { secret, ...only('over') }),
  confirm_app: choice<Answers['confirm_app']>('status', {
    recovery: object({ status: literal('recovery'), codes: list(word, { maxItems: 100 }) }),
    ...only('wrong', 'over'),
  }),
  confirm_recovery: choice<Answers['confirm_recovery']>('status', only('done', 'wrong', 'over', 'not_recorded', 'not_saved')),
  factor_off: choice<Answers['factor_off']>('status', only('done', 'over', 'not_recorded', 'not_saved')),
  password: choice<Answers['password']>('status', only('done', 'bad_password', 'over', 'not_recorded', 'not_saved')),
};
