/**
 * Which part may import what. An import is how code gets authority: what isn't
 * listed (the network, child processes, packages) can't be reached from there.
 * A new folder under src/ needs its own entry.
 */
import path from 'node:path';

import { guard } from './lib/rule.ts';
import { moduleReferences, type ParsedFile } from './lib/syntax.ts';

interface Layer {
  /** Other folders it may import from. */
  readonly layers: readonly string[];
  /** Node built-ins it may use. */
  readonly builtins: readonly string[];
}

const LAYERS: Readonly<Record<string, Layer>> = {
  'src/core': { layers: [], builtins: [] },
  'src/cli': { layers: ['src/core'], builtins: ['node:fs', 'node:util'] },
  // Runs any implementation from the outside, so it never sees the code under test.
  'tests/integration': {
    layers: [],
    builtins: ['node:assert/strict', 'node:child_process', 'node:fs', 'node:os', 'node:path', 'node:test'],
  },
};

const layerOf = (file: string): string => file.split('/').slice(0, 2).join('/');

function allowed(file: ParsedFile, specifier: string | null): boolean {
  const own = layerOf(file.path);
  const layer = LAYERS[own];
  if (layer === undefined || specifier === null) return false;
  if (specifier.startsWith('node:')) return layer.builtins.includes(specifier);
  if (!specifier.startsWith('.')) return false;
  const target = layerOf(path.posix.join(path.posix.dirname(file.path), specifier));
  return target === own || layer.layers.includes(target);
}

const core = (text: string) => ({ path: 'src/core/policy/sample.ts', text });
const cli = (text: string) => ({ path: 'src/cli/commands/sample.ts', text });

guard({
  name: 'each folder imports only what its layer allows',
  files: ['src/**/*.ts', 'tests/integration/**/*.ts'],
  find: (file) =>
    LAYERS[layerOf(file.path)] === undefined
      ? [file.source]
      : moduleReferences(file).filter(({ specifier }) => !allowed(file, specifier)).map(({ node }) => node),
  advice: 'move the code to the layer that may do this, or change LAYERS here and say why in docs/design.md#layers',
  bad: [
    core("import { readFileSync } from 'node:fs';"),
    core("import type { CliIo } from '../../cli/io.ts';"),
    core("export * from '../../cli/io.ts';"),
    core("type Io = import('../../cli/io.ts').CliIo;"),
    core("import 'left-pad';"),
    cli("const net = await import('node:net');"),
    cli('const any = await import(name);'),
    cli("import fs from 'fs';"),
    { path: 'src/new-folder/index.ts', text: 'export const x = 1;' },
    { path: 'tests/integration/sample.test.ts', text: "import { main } from '../../src/cli/main.ts';" },
  ],
  good: [
    core("import { terminalSafe } from '../text/terminal-safe.ts';"),
    cli("import { terminalSafe } from '../../core/text/terminal-safe.ts';\nimport { parseArgs } from 'node:util';"),
    core("// import 'node:fs';\nconst text = \"import 'node:fs'\";"),
  ],
});
