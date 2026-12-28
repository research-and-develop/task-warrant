/** JSON-RPC 2.0 as MCP uses it: what a line means, and how an answer is written. */
import { parseJson } from '../../kit/json/index.ts';
import { record, type UnknownRecord } from '../../kit/schema/index.ts';
import type { Line } from '../../wire/index.ts';

export type RequestId = string | number;

export const ERROR = {
  parse: -32700,
  invalidRequest: -32600,
  methodNotFound: -32601,
  invalidParams: -32602,
  unsupportedVersion: -32022,
} as const;

/** Tells the sender what is wrong without repeating anything that was sent. */
export interface RpcError {
  readonly code: (typeof ERROR)[keyof typeof ERROR];
  readonly message: string;
  readonly data?: object;
}

export type Message =
  | { readonly kind: 'request'; readonly id: RequestId; readonly method: string; readonly params: UnknownRecord }
  | { readonly kind: 'notification'; readonly method: string; readonly params: UnknownRecord }
  /** Needs no answer and does nothing: an answer to a question we never asked, or a notification we can't read. */
  | { readonly kind: 'ignored' }
  | { readonly kind: 'bad'; readonly id: RequestId | null; readonly error: RpcError };

const MAX_DEPTH = 32;
const MAX_ID_LENGTH = 128;

const anyRecord = record();

/** A plain object, or null. */
export function asRecord(value: unknown): UnknownRecord | null {
  const parsed = anyRecord.parse(value);
  return parsed.ok ? parsed.value : null;
}

/** Unknown fields are ignored: clients add their own. */
export function readMessage(line: Line): Message {
  if (!line.ok) return line.problem === 'too-long' ? bad(ERROR.invalidRequest, 'the message is too long') : bad(ERROR.parse, 'not UTF-8');
  const json = parseJson(line.text, { maxLength: line.text.length, maxDepth: MAX_DEPTH });
  if (!json.ok) return bad(ERROR.parse, `not a JSON message: ${json.problem}`);
  const message = asRecord(json.value);
  if (message === null) return bad(ERROR.invalidRequest, 'a message is one JSON object');
  if (message['method'] === undefined && ('result' in message || 'error' in message)) return { kind: 'ignored' };

  const id = 'id' in message ? readId(message['id']) : undefined;
  if (id === null) return bad(ERROR.invalidRequest, `an id is a whole number or a text of at most ${MAX_ID_LENGTH} characters`);
  const { jsonrpc, method } = message;
  if (jsonrpc !== '2.0' || typeof method !== 'string') return bad(ERROR.invalidRequest, 'a message has "jsonrpc": "2.0" and a "method"', id);
  const params = message['params'] === undefined ? {} : asRecord(message['params']);
  if (params === null && id === undefined) return { kind: 'ignored' };
  if (params === null) return bad(ERROR.invalidParams, '"params" is an object', id);
  return id === undefined ? { kind: 'notification', method, params } : { kind: 'request', id, method, params };
}

export function readId(value: unknown): RequestId | null {
  if (typeof value === 'string') return value.length <= MAX_ID_LENGTH ? value : null;
  return typeof value === 'number' && Number.isSafeInteger(value) ? value : null;
}

const bad = (code: RpcError['code'], message: string, id: RequestId | null = null): Message => ({ kind: 'bad', id, error: { code, message } });

export const resultLine = (id: RequestId, result: object): string => toLine({ jsonrpc: '2.0', id, result });

/** Without an id when we can't tell which request it was: the specification has no `null` there. */
export const errorLine = (id: RequestId | null, error: RpcError): string => toLine({ jsonrpc: '2.0', ...(id === null ? {} : { id }), error });

/** Some readers, Node's `readline` among them, also end a line at U+2028 and U+2029. */
const toLine = (message: object): string =>
  JSON.stringify(message).replaceAll('\u2028', '\\u2028').replaceAll('\u2029', '\\u2029');
