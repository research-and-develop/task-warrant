/** What the service may answer about one script on several servers. */
import type { GroupResult, GroupView, NotBegun, SkipReason } from '../core/jobs/client-side.ts';
import type { On, Said } from '../core/jobs/together.ts';
import { MAX_SERVERS } from '../core/servers/server.ts';
import { choice, either, integer, list, literal, object, oneOf, orNull, type Schema, string } from '../kit/schema/index.ts';

const text = string({ maxLength: 1_024, pattern: '^[^]*$', description: 'a text' });
const printed = string({ maxLength: 256 * 1024, pattern: '^[^]*$', description: 'a text' });
export const yesOrNo: Schema<boolean> = { jsonSchema: { type: 'boolean' }, parse: (value, path) => (value === true ? literal(true) : literal(false)).parse(value, path) };
export const failureCode = oneOf('exit_code', 'timed_out', 'too_much_output', 'copy_damaged', 'no_secret', 'no_login', 'no_program', 'no_folder', 'no_stop', 'internal');

const names = list(text, { maxItems: MAX_SERVERS });
const allBut = object({ all_but: names });
const on: Schema<On> = {
  jsonSchema: { anyOf: [literal('all').jsonSchema, allBut.jsonSchema, names.jsonSchema] },
  parse: (value, path) => (typeof value === 'string' ? literal('all') : Array.isArray(value) ? names : allBut).parse(value, path),
};

const ended = { on, exit_code: orNull(integer({ min: Number.MIN_SAFE_INTEGER })), may_still_run: yesOrNo };
const reason: Schema<SkipReason> = oneOf('cancelled', 'denied', 'busy', 'outdated', 'not_recorded');
const result = choice<GroupResult>('status', {
  succeeded: object({ status: literal('succeeded'), ...ended }),
  failed: object({ status: literal('failed'), code: failureCode, ...ended }),
  cancelled: object({ status: literal('cancelled'), ...ended }),
  skipped: object({ status: literal('skipped'), reason, on }),
});

/** Each at least a few characters of the room that they share. */
const said: Schema<readonly Said[]> = list(object({ on, text: printed }), { maxItems: 10_000 });
const count = integer({ min: 0 });
const about = { group_id: text, script: text, version: text, servers: count };
const progress = { ...about, ended: count, running: count, waiting: count };

export const groupAnswers: { readonly [S in GroupView['status']]: Schema<GroupView> } = {
  running: object({ status: literal('running'), ...progress }),
  cancelling: object({ status: literal('cancelling'), ...progress }),
  ended: object({ status: literal('ended'), ...about, results: list(result, { maxItems: MAX_SERVERS }), output: said, errors: said, shortened: yesOrNo }),
};

const one = { script: text, version: text, target: text };
export const notBegun: { readonly [S in NotBegun['status']]: Schema<NotBegun> } = {
  waiting: object({ status: literal('waiting'), ...one }),
  skipped: object({ status: literal('skipped'), reason, ...one }),
};

export const deniedServers = either(object({ status: literal('denied') }), object({ status: literal('denied'), targets: names }));
export const planned = either(object({ status: literal('planned'), plan_id: text, expires_at: text }), object({ status: literal('planned'), plan_id: text, expires_at: text, servers: count }));
export const targets: Schema<'all' | readonly string[]> = {
  jsonSchema: { anyOf: [literal('all').jsonSchema, names.jsonSchema] },
  parse: (value, path) => (typeof value === 'string' ? literal('all') : names).parse(value, path),
};
export const serverNames = names;
