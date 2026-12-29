/** Who may ask for what. Every web page that you visit can send requests to this computer. */
import type { IncomingHttpHeaders } from 'node:http';

export interface Asked {
  readonly method: string;
  readonly path: string;
  readonly headers: IncomingHttpHeaders;
}

export type Ruled = { readonly status: 'page' | 'call' } | { readonly status: 'elsewhere' } | { readonly status: 'refused' };

const JSON_TYPE = 'application/json';

/** `host` is ours with its port, such as `localhost:27613`. `elsewhere`: right computer, wrong name. */
export function ruled({ method, path, headers }: Asked, host: string): Ruled {
  const port = host.slice(host.indexOf(':'));
  if (method === 'GET' && (headers.host === `127.0.0.1${port}` || headers.host === `[::1]${port}`) && path === '/') return { status: 'elsewhere' };
  // Any other name was pointed at this computer by somebody else.
  if (headers.host !== host) return { status: 'refused' };
  if (method === 'GET') return { status: 'page' };
  const isOurPage = headers.origin === `http://${host}` && headers['sec-fetch-site'] === 'same-origin';
  // Another page can't send this type without asking first, and that question is refused as well.
  return { status: method === 'POST' && isOurPage && headers['content-type'] === JSON_TYPE ? 'call' : 'refused' };
}

/** For every answer. Nothing is kept, nothing is loaded from elsewhere, and no other page can show or open it. */
export const HEADERS: Readonly<Record<string, string>> = {
  'cache-control': 'no-store',
  'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-resource-policy': 'same-origin',
  'permissions-policy': 'publickey-credentials-get=(self), publickey-credentials-create=(self)',
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
};
