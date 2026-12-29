import type { Factor } from '../core/operator/desk.ts';
import { lastStepAt, type readCode, stepOf } from './codes.ts';
import type { Content } from './sealed-file.ts';

export interface Judged {
  readonly factor: Factor;
  /** What to keep, so that this code counts only once. */
  readonly content: Content;
}

/** What a code is worth beside the right password. `used-code` is right and too late: that is no attempt to guess. */
export function judge(content: Content, kind: ReturnType<typeof readCode>['kind'], code: string, time: number): Judged | 'wrong-code' | 'used-code' {
  if (content.secret === null) return { factor: 'none', content };
  if (kind === 'recovery') {
    if (!content.recovery.includes(code)) return 'wrong-code';
    // A clock that was once far ahead would make every later code look used. This puts it right.
    const last_step = Math.min(content.last_step, lastStepAt(time));
    return { factor: 'recovery_code', content: { ...content, recovery: content.recovery.filter((other) => other !== code), last_step } };
  }
  const step = stepOf(Buffer.from(content.secret, 'base64'), code, time);
  if (step === null) return 'wrong-code';
  return step <= content.last_step ? 'used-code' : { factor: 'code', content: { ...content, last_step: step } };
}
