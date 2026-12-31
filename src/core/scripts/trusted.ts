import type { Header } from './header.ts';

/** A script that the operator trusts, in the version that counts now. Its name stands in its first lines. */
export interface TrustedScript {
  readonly header: Header;
  /** Of the script with all its files. */
  readonly checksum: string;
}

/** Enough to tell two versions apart, and short enough to be read. */
export const versionOf = ({ checksum }: Pick<TrustedScript, 'checksum'>): string => checksum.slice(0, 12);
