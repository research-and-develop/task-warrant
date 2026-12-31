/** How to get into a server. Whoever holds one can log in there, and can't learn the key. */
export interface Login {
  readonly user: string;
  readonly address: string;
  readonly port: number;
  /** The key that proves which server it is, as `<kind> <base64>`. */
  readonly identity: string;
  /** True: the server knows only the old key exchange, and the operator allowed that. */
  readonly isOld: boolean;
  readonly key: LoginKey;
}

export interface LoginKey {
  readonly kind: string;
  /** The public half, as SSH writes it. */
  readonly blob: Uint8Array;
  /** The signature, as SSH writes it. */
  sign(data: Uint8Array): Uint8Array;
}
