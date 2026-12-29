import { APP, isPasskeyName, MAX_PASSKEYS } from '../core/operator/desk.ts';
import type { Content, Passkey } from './sealed-file.ts';

/** Why one with this name can't be added, or null. `no_factor`: there are no recovery codes, and whoever loses the only passkey is locked out. */
export function whyNotAdd({ secret, passkeys }: Content, name: string): 'bad_name' | 'name_taken' | 'too_many' | 'no_factor' | null {
  if (!isPasskeyName(name)) return 'bad_name';
  if (secret === null && passkeys.length === 0) return 'no_factor';
  if (passkeys.some((other) => other.name === name)) return 'name_taken';
  return passkeys.length >= MAX_PASSKEYS ? 'too_many' : null;
}

/** Null when it can't be added, also when this very passkey is there under another name. */
export const withPasskey = (content: Content, passkey: Passkey): Content | null =>
  whyNotAdd(content, passkey.name) !== null || content.passkeys.some(({ id }) => id === passkey.id) ? null : { ...content, passkeys: [...content.passkeys, passkey] };

/** The recovery codes stay. `last`: what is left would be the password alone. `no_recovery`: whoever loses the passkeys then is locked out. */
export function withoutFactor(content: Content, name: string): Content | 'unknown' | 'last' | 'no_recovery' {
  const left = content.passkeys.filter((passkey) => passkey.name !== name);
  if (name === APP) {
    if (content.secret === null) return 'unknown';
    if (left.length === 0) return 'last';
    return content.recovery.length === 0 ? 'no_recovery' : { ...content, secret: null, last_step: 0 };
  }
  if (left.length === content.passkeys.length) return 'unknown';
  return left.length === 0 && content.secret === null ? 'last' : { ...content, passkeys: left };
}
