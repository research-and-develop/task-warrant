/** The operator's calls after a sign-in, checked at both ends. Internal, like the rest of the link: both come in one package. */
import { type Answers, type Asked, type DeskCall, MAX_AGENTS, MAX_MINUTES, MAX_PASSKEYS } from '../core/operator/desk.ts';
import { MAX_SCRIPT_BYTES } from '../core/scripts/script.ts';
import { MAX_SERVERS, SERVER_PATTERN } from '../core/servers/server.ts';
import { askedBackup, backupAnswers, copy } from './backup-words.ts';
import { askedServer, serverAnswers } from './server-words.ts';
import { choice, integer, list, literal, object, oneOf, orNull, type Schema, string } from '../kit/schema/index.ts';

const text = (maxLength: number) => string({ maxLength, pattern: '^[^]*$', description: 'a text' });
const [secretText, codeText] = [text(1_024), text(100)];
const names = (maxItems: number) => list(string({ maxLength: 32, pattern: '^[a-z0-9-]+$', description: 'an agent' }), { maxItems });
const word = text(100);
const count = integer({ min: 0 });
const pattern = string({ maxLength: 63, pattern: SERVER_PATTERN.source, description: 'the name of a server, or a pattern with *' });
const flag: Schema<boolean> = { jsonSchema: { type: 'boolean' }, parse: (value, path) => (value === true ? literal(true) : literal(false)).parse(value, path) };
const nothing = object({});
const scriptText = text(MAX_SCRIPT_BYTES);
const checksum = string({ maxLength: 64, pattern: '^[0-9a-f]{64}$', description: 'a checksum' });
const MAX_SCRIPT_NAMES = 500;
const orElse = <T, const W extends string>(schema: Schema<T>, words: Schema<W>): Schema<T | W> => ({
  jsonSchema: { anyOf: [schema.jsonSchema, words.jsonSchema] },
  parse: (value, path) => (typeof value === 'string' ? words.parse(value, path) : schema.parse(value, path)),
});
const minutes: Schema<number | null> = {
  jsonSchema: {},
  parse: (value, path) => (value === null ? literal(null).parse(value, path) : integer({ min: 1, max: MAX_MINUTES }).parse(value, path)),
};

export const deskInputs: { readonly [C in DeskCall]: Schema<Asked[C]> } = {
  sign_in: object({ purpose: oneOf('unlock', 'password', 'second-factor', 'trust', 'servers'), password: secretText, code: codeText }),
  offer: object({ who: orElse(names(MAX_AGENTS), oneOf('last', 'all')), minutes, only: orNull(list(word, { maxItems: MAX_SCRIPT_NAMES })), read_only: flag, on: orNull(list(pattern, { maxItems: MAX_SERVERS })) }),
  open: nothing,
  set_up: object({ password: secretText }),
  new_factor: nothing,
  confirm_app: object({ code: codeText }),
  confirm_recovery: object({ code: codeText }),
  factor_off: nothing,
  password: object({ password: secretText }),
  page: object({ purpose: oneOf('unlock', 'password', 'second-factor', 'trust', 'servers', 'passkey') }),
  page_result: nothing,
  passkey: object({ name: word }),
  passkey_result: nothing,
  factors: nothing,
  remove_factor: object({ name: word }),
  script: object({ anew: flag, was: orNull(checksum), text: scriptText, files: list(object({ path: text(200), text: scriptText }), { maxItems: 20 }) }),
  trust: nothing,
  untrust: object({ names: list(word, { maxItems: MAX_SCRIPT_NAMES }) }),
  server: askedServer,
  backup: askedBackup,
};

/** One schema for each of these words, for answers that say nothing else. */
const only = <const S extends string>(...words: readonly S[]): Readonly<Record<string, Schema<{ readonly status: S }>>> =>
  Object.fromEntries(words.map((status) => [status, object({ status: literal(status) })]));

const offer = object({
  status: literal('offer'), environment: word, agents: names(MAX_AGENTS), added: names(MAX_AGENTS), closed: names(MAX_AGENTS), fresh: names(MAX_AGENTS), more: count,
  targets: list(word, { maxItems: MAX_SERVERS }), more_targets: count, closed_targets: orNull(count), missing: list(word, { maxItems: 100 }), ending: list(object({ secret: word, ends: word, servers: list(word, { maxItems: MAX_SERVERS }), more_servers: count }), { maxItems: 100 }), more_ending: count, without_end: count, no_backup: flag, only: orNull(list(word, { maxItems: MAX_SCRIPT_NAMES })), read_only: flag, scripts: count, changing: list(word, { maxItems: 100 }), more_changing: count, held: count, is_damaged: flag,
  until: word, running: count,
});
const secret = object({ status: literal('secret'), secret: word });
const signedIn = object({
  status: literal('signed_in'), factor: oneOf('code', 'recovery_code', 'passkey', 'none'),
  recovery_left: count, wrong_passwords: count, wrong_codes: count, wrong_passkeys: count, session: oneOf('open', 'locked'), running: count,
});

export const deskAnswers: { readonly [C in DeskCall]: Schema<Answers[C]> } = {
  sign_in: choice<Answers['sign_in']>('status', {
    signed_in: signedIn,
    paused: object({ status: literal('paused'), until: word }),
    ...only('wrong', 'interrupted', 'not_saved', 'not_set_up', 'damaged'),
  }),
  offer: choice<Answers['offer']>('status', { offer, no_key: object({ status: literal('no_key'), agents: names(MAX_AGENTS) }), no_server: object({ status: literal('no_server'), names: list(word, { maxItems: MAX_SERVERS }) }), not_trusted: object({ status: literal('not_trusted'), names: list(word, { maxItems: MAX_SCRIPT_NAMES }) }), ...only('too_many_agents', 'vault_damaged', 'vault_newer', 'over') }),
  open: choice<Answers['open']>('status', { open: object({ status: literal('open'), copy: orNull(copy) }), ...only('not_recorded', 'vault_damaged', 'vault_newer', 'over') }),
  set_up: choice<Answers['set_up']>('status', { secret, ...only('exists', 'damaged', 'bad_password') }),
  new_factor: choice<Answers['new_factor']>('status', { secret, ...only('over') }),
  confirm_app: choice<Answers['confirm_app']>('status', {
    recovery: object({ status: literal('recovery'), codes: list(word, { maxItems: 100 }) }),
    ...only('wrong', 'over'),
  }),
  confirm_recovery: choice<Answers['confirm_recovery']>('status', only('done', 'wrong', 'over', 'not_recorded', 'not_saved')),
  factor_off: choice<Answers['factor_off']>('status', only('done', 'over', 'not_recorded', 'not_saved')),
  password: choice<Answers['password']>('status', only('done', 'bad_password', 'over', 'not_recorded', 'not_saved')),
  page: choice<Answers['page']>('status', { page: object({ status: literal('page'), address: word, words: word }), ...only('no_page', 'not_set_up', 'damaged') }),
  page_result: choice<Answers['page_result']>('status', {
    signed_in: signedIn,
    ...only('waiting', 'wrong', 'interrupted', 'not_saved', 'not_set_up', 'damaged', 'over', 'replaced', 'too_late'),
  }),
  passkey: choice<Answers['passkey']>('status', only('waiting', 'over', 'bad_name', 'name_taken', 'too_many', 'no_factor')),
  passkey_result: choice<Answers['passkey_result']>('status', only('waiting', 'done', 'not_usable', 'over', 'not_recorded', 'not_saved')),
  factors: choice<Answers['factors']>('status', {
    factors: object({
      status: literal('factors'), app: flag,
      passkeys: list(object({ name: word, added: word }), { maxItems: MAX_PASSKEYS }), recovery_left: count,
    }),
    ...only('over'),
  }),
  remove_factor: choice<Answers['remove_factor']>('status', only('done', 'unknown', 'last', 'no_recovery', 'over', 'not_recorded', 'not_saved')),
  script: choice<Answers['script']>('status', only('taken', 'bad_script', 'other_version', 'list_damaged', 'too_many', 'over')),
  trust: choice<Answers['trust']>('status', { done: object({ status: literal('done'), open_for: names(MAX_AGENTS), missing: list(word, { maxItems: 100 }) }), ...only('nothing', 'over', 'not_recorded', 'not_saved') }),
  untrust: choice<Answers['untrust']>('status', only('done', 'unknown', 'over', 'not_recorded', 'not_saved')),
  server: choice<Answers['server']>('status', { ...serverAnswers, ...only('exists', 'unknown', 'too_many', 'bad_secret', 'no_login', 'vault_damaged', 'vault_newer', 'over', 'not_recorded', 'not_saved') }),
  backup: choice<Answers['backup']>('status', { ...backupAnswers, ...only('bad_folder', 'bad_key', 'no_backup', 'newer', 'other_key', 'damaged', 'nothing', 'too_many', 'vault_damaged', 'vault_newer', 'over', 'not_recorded', 'not_saved') }),
};
