import path from 'node:path';

export const ROOT = path.resolve(import.meta.dirname, '..', '..');

/** The pinned compiler, started through Node: npm's .cmd shims need a shell on Windows. */
export const TSC = path.join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc');
