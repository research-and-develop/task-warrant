/**
 * How both ends prove that they have the same key, without sending it, and how
 * everything after that is encrypted: TLS 1.3 with a pre-shared key. This is
 * the only suite both sides know, so nobody can talk them into a weaker one.
 * It never changes, or a new `twarrant lock` could not stop an old service.
 */
export const SUITE = {
  minVersion: 'TLSv1.3',
  maxVersion: 'TLSv1.3',
  ciphers: 'TLS_CHACHA20_POLY1305_SHA256',
  ecdhCurve: 'X25519MLKEM768',
} as const;
