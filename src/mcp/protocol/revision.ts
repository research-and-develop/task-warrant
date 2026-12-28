/** Which revision of MCP a request speaks. Revision 2026-07-28 says so in every request, the older ones once, in `initialize`. */
import type { UnknownRecord } from '../../kit/schema/index.ts';
import { asRecord, ERROR, type RpcError } from './messages.ts';

const MODERN = '2026-07-28';
/** Newest first. A client that asks for another one is offered the newest. */
const WITH_HANDSHAKE = ['2025-11-25', '2025-06-18'] as const;

export const MODERN_VERSIONS: readonly string[] = [MODERN];

const VERSION = 'io.modelcontextprotocol/protocolVersion';
const CAPABILITIES = 'io.modelcontextprotocol/clientCapabilities';
const MAX_VERSION_LENGTH = 64;

/** `before-handshake`: nothing said so far. */
export type Revision = 'modern' | 'handshake' | 'before-handshake';

export function revisionOf(params: UnknownRecord, handshakeDone: boolean): Revision | RpcError {
  const meta = asRecord(params['_meta']) ?? {};
  const version = meta[VERSION];
  if (version === undefined) return handshakeDone ? 'handshake' : 'before-handshake';
  if (typeof version !== 'string' || version.length > MAX_VERSION_LENGTH) return { code: ERROR.invalidParams, message: `"_meta" has a version in "${VERSION}"` };
  if (version !== MODERN) return { code: ERROR.unsupportedVersion, message: 'Unsupported protocol version', data: { supported: MODERN_VERSIONS, requested: version } };
  if (asRecord(meta[CAPABILITIES]) === null) return { code: ERROR.invalidParams, message: `"_meta" has an object in "${CAPABILITIES}"` };
  return 'modern';
}

export const MISSING_VERSION: RpcError = {
  code: ERROR.invalidParams,
  message: `say which protocol version you speak: in "_meta" as "${VERSION}", or with "initialize" first`,
};

/** What `initialize` answers to the version asked for. */
export function agreedVersion(asked: string): string {
  return WITH_HANDSHAKE.find((version) => version === asked) ?? WITH_HANDSHAKE[0];
}
