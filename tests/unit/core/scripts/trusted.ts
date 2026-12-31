import type { Header } from '../../../../src/core/scripts/header.ts';
import type { TrustedScript } from '../../../../src/core/scripts/trusted.ts';

/** A trusted script that nobody can run. `version`: one letter or digit of its checksum. */
export const trusted = (name: string, change: Partial<Header> = {}, version = 'a'): TrustedScript => ({
  checksum: version.repeat(64),
  header: { language: 'bash', name, about: 'x', changes: null, login: null, secrets: [], args: [], files: [], minutes: 1, ...change },
});
