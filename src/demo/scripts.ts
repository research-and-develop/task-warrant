/** Made-up scripts for the quick try: what they would print is fixed. No process, no file, no network. */
import type { Runner } from '../broker/runner.ts';
import type { ScriptRun } from '../core/scripts/ended.ts';
import type { Header } from '../core/scripts/header.ts';
import type { TrustedScript } from '../core/scripts/trusted.ts';

const script = (letter: string, header: Pick<Header, 'name' | 'about'> & Partial<Header>): TrustedScript => ({
  checksum: letter.repeat(64),
  header: { language: 'bash', changes: null, login: null, minutes: 1, secrets: [], args: [], files: [], ...header },
});

/** By their names. tests/fixtures/v1/scripts holds real ones that say the same. */
export const demoScripts: readonly TrustedScript[] = [
  script('a', { name: 'broken-report', about: 'Fails, to show how that looks', secrets: ['DB_PASSWORD'] }),
  script('b', { name: 'disk-report', about: 'Which disks are fuller than a limit', args: [{ name: 'limit', kind: 'number', min: 1, max: 100 }] }),
  script('c', { name: 'pack-notes', about: 'Pack old notes, very slowly', changes: 'packs notes', minutes: 5 }),
  script('d', { name: 'slow-report', about: 'Takes five minutes, unless it is stopped', minutes: 5 }),
];

export const demoRunner: Runner = {
  async run({ script: { header }, target, args }, signal) {
    switch (header.name) {
      case 'disk-report':
        return ended(0, `Disks of ${target} from ${args['limit'] ?? 0} % on:\n/dev/sda1 64G 52G 82% /\n`);
      case 'broken-report':
        return ended(3, '', 'login failed for backup:[DB_PASSWORD]\n');
      default:
        await stopOf(signal);
        return { ended: 'stopped', exitCode: null, output: 'waiting\n', errors: '', isAllGone: true, isRemoved: true };
    }
  },
};

const ended = (exitCode: number, output: string, errors = ''): ScriptRun => ({ ended: 'by_itself', exitCode, output, errors, isAllGone: true, isRemoved: true });

const stopOf = (signal: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    if (signal.aborted) resolve();
    signal.addEventListener('abort', () => {
      resolve();
    }, { once: true });
  });
