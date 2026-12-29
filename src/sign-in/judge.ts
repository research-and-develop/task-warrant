import type { Factor } from '../core/operator/desk.ts';
import { lastStepAt, readCode, stepOf } from './codes.ts';
import { type Expected, isUsedBy, type Used } from './passkey.ts';
import type { Content } from './sealed-file.ts';

/** What stands beside the password: a text that somebody typed, or a passkey that somebody used, with the question it answers. */
export type Proof = string | { readonly used: Used; readonly expected: Expected };

export interface Judged {
  readonly factor: Factor;
  /** What to keep, so that this code counts only once. */
  readonly content: Content;
}

export type WrongProof = 'wrong-code' | 'wrong-passkey';

/** What a proof is worth beside the right password. `used-code` is right and too late: that is no attempt to guess. */
export function judge(content: Content, proof: Proof, time: number): Judged | WrongProof | 'used-code' {
  if (content.secret === null && content.passkeys.length === 0) return { factor: 'none', content };
  if (typeof proof !== 'string') {
    // The key is that of the seal, and so is its algorithm.
    const key = content.passkeys.find(({ id }) => id === proof.used.id);
    return key !== undefined && isUsedBy(key, proof.used, proof.expected) ? { factor: 'passkey', content } : 'wrong-passkey';
  }
  const { kind, code } = readCode(proof);
  if (kind === 'recovery') {
    if (!content.recovery.includes(code)) return 'wrong-code';
    // A clock that was once far ahead would make every later code look used. This puts it right.
    const last_step = Math.min(content.last_step, lastStepAt(time));
    return { factor: 'recovery_code', content: { ...content, recovery: content.recovery.filter((other) => other !== code), last_step } };
  }
  // Without an app only a passkey or a recovery code counts.
  const step = content.secret === null ? null : stepOf(Buffer.from(content.secret, 'base64'), code, time);
  if (step === null) return 'wrong-code';
  return step <= content.last_step ? 'used-code' : { factor: 'code', content: { ...content, last_step: step } };
}
