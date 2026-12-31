/** What the page asks the service, and what can come back. */

import type { NewPasskey } from './passkeys.ts';

export interface Open {
  readonly ticket: string;
  readonly purpose: string;
  /** Null: the person has to type them, so the page doesn't know them. */
  readonly words: string | null;
  readonly app: boolean;
  readonly factor: boolean;
  ids: readonly string[];
  challenge: string;
}

export type Said =
  | ({ readonly status: 'open' } & Open)
  | { readonly status: 'wrong' | 'use'; readonly challenge: string }
  | { readonly status: 'paused'; readonly challenge: string; readonly until: string }
  | ({ readonly status: 'make' } & NewPasskey)
  | { readonly status: 'none' | 'taken' | 'other_words' | 'signed_in' | 'over' | 'busy' | 'waiting' | 'done' | 'not_recorded' | 'not_saved' | 'no_answer' };
export type Make = Extract<Said, { readonly status: 'make' }>;

export async function ask(path: string, body: object): Promise<Said> {
  try {
    const response = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), cache: 'no-store', redirect: 'error' });
    return response.ok ? await response.json() : { status: 'no_answer' };
  } catch {
    return { status: 'no_answer' };
  }
}
