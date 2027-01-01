/** The two kinds of code that stand beside the password: from an authenticator app (RFC 6238), and for recovery. */
import { createHmac, randomBytes } from 'node:crypto';

import { base32 } from '../kit/base32/index.ts';

const STEP_MS = 30_000;
/** Codes of the step before and the one after count too: the clocks of two devices differ. */
const STEPS_OFF = 1;
const SECRET_BYTES = 20;
const RECOVERY_CODES = 8;
const RECOVERY_BYTES = 10;

export const newSecret = (): Uint8Array => randomBytes(SECRET_BYTES);

export const newRecoveryCodes = (): readonly string[] => Array.from({ length: RECOVERY_CODES }, () => base32(randomBytes(RECOVERY_BYTES)));

/** SHA-1 and six digits, because every authenticator app knows that. */
export function appCode(secret: Uint8Array, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac('sha1', secret).update(counter).digest();
  const start = (mac.at(-1) ?? 0) & 0x0f;
  return String((mac.readUInt32BE(start) & 0x7fff_ffff) % 1_000_000).padStart(6, '0');
}

export const stepAt = (time: number): number => Math.floor(time / STEP_MS);

/** The step this code belongs to, or null when it belongs to none that counts now. */
export function stepOf(secret: Uint8Array, code: string, time: number): number | null {
  const now = stepAt(time);
  if (!Number.isSafeInteger(now) || now < STEPS_OFF) return null;
  let found: number | null = null;
  // The newest that fits. All are computed, so the time it takes says nothing.
  for (let step = now - STEPS_OFF; step <= now + STEPS_OFF; step++) if (appCode(secret, step) === code) found = step;
  return found;
}

/** The furthest step that a code can have now. */
export const lastStepAt = (time: number): number => stepAt(time) + STEPS_OFF;

/** What somebody typed, without the spaces and dashes that make it easier to read. */
export function readCode(typed: string): { readonly kind: 'app' | 'recovery' | 'neither'; readonly code: string } {
  const code = typed.replaceAll(/[\s-]/gu, '').toUpperCase();
  return { kind: /^\d{6}$/.test(code) ? 'app' : /^[A-Z2-7]{16}$/.test(code) ? 'recovery' : 'neither', code };
}
