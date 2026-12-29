import { newRecoveryCodes, newSecret, readCode, stepOf } from './codes.ts';
import type { Content } from './sealed-file.ts';

/** A second factor on its way: it counts for nothing until its owner has shown both parts of it. */
export class NewFactor {
  readonly secret = newSecret();
  readonly #recovery = newRecoveryCodes();
  #step: number | null = null;

  /** The recovery codes, once a code proves that the app has the secret. */
  confirmApp(typed: string, time: number): readonly string[] | null {
    this.#step = stepOf(this.secret, readCode(typed).code, time) ?? this.#step;
    return this.#step === null ? null : this.#recovery;
  }

  /** What to keep, once one recovery code proves that somebody has them. No passkey stays: it may be on the phone that was lost. */
  confirmRecovery(typed: string): Pick<Content, 'secret' | 'recovery' | 'last_step' | 'passkeys'> | null {
    if (this.#step === null || !this.#recovery.includes(readCode(typed).code)) return null;
    return { secret: Buffer.from(this.secret).toString('base64'), recovery: this.#recovery, last_step: this.#step, passkeys: [] };
  }
}
