/** What the operator can ask about servers after a sign-in for that, and what comes back. No answer holds a secret or a private key. */
import type { Copy } from '../backup/asked.ts';
import type { ServerFacts, ServerLogin } from './server.ts';

/** One thing to do for each sign-in. `look` and `try` change nothing, so they may come before it. `try` also right after it. */
export type AskedServer =
  /** `anew`: they know that the vault is damaged, and that this begins another one. */
  | { readonly do: 'add'; readonly name: string; readonly login: ServerLogin | null; readonly anew: boolean }
  | { readonly do: 'look'; readonly name: string }
  | { readonly do: 'change'; readonly name: string; readonly login: ServerLogin }
  | { readonly do: 'try'; readonly name: string }
  | { readonly do: 'remove'; readonly name: string }
  /** `value` null: it is taken away. `ends`: until when it works, or null when nobody said it. */
  | { readonly do: 'secret'; readonly name: string; readonly value: string | null; readonly ends: string | null; readonly servers: readonly string[] }
  /** Another end for the value that is there. */
  | { readonly do: 'ends'; readonly name: string; readonly ends: string; readonly servers: readonly string[] };

export type ServerAnswer =
  /** `line`: for the server, so that it lets us in. `missing`: secrets that trusted scripts want and this server doesn't have. `copy`: what has to go to the backup now. */
  | { readonly status: 'done'; readonly line: string | null; readonly missing: readonly string[]; readonly copy: Copy | null }
  | { readonly status: 'server'; readonly line: string | null; readonly facts: ServerFacts }
  /** `said`: the last words of `ssh`. `is_new`: the server can do the hybrid exchange now, so the exception for it is over. */
  | { readonly status: 'tried'; readonly result: LoginResult; readonly said: string; readonly is_new: boolean; readonly copy: Copy | null }
  | { readonly status: 'exists' | 'unknown' | 'too_many' | 'bad_secret' | 'no_login' | 'vault_damaged' | 'vault_newer' };

/** `refused`: it is the right server, and it doesn't know our key. */
export type LoginResult = 'ready' | 'refused' | 'other_identity' | 'old_exchange' | 'unreachable' | 'failed';
