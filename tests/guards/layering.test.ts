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
  // Reusable modules, one folder each: other projects must be able to take one alone.
  'src/kit': { layers: [], builtins: [] },
  'src/core': { layers: ['src/kit'], builtins: [] },
  // Bytes and lines, for both sides. Apart from the kit, which has to do without TextDecoder.
  'src/wire': { layers: [], builtins: [] },
  'src/service': { layers: ['src/core', 'src/kit'], builtins: ['node:crypto'] },
  // Neither side sees the other: whoever connects them passes one to the other.
  'src/broker': { layers: ['src/core', 'src/kit'], builtins: [] },
  // Password, codes and their file. Gets the bytes of it, so it knows no folder.
  'src/sign-in': { layers: ['src/core', 'src/kit'], builtins: ['node:crypto'] },
  // Which scripts are trusted, and their copies as bytes. Gets a place to keep them, so it knows no folder.
  'src/scripts': { layers: ['src/core', 'src/kit'], builtins: ['node:crypto'] },
  // Scripts in a repository. It can read any file, so it is apart from everything that keeps or trusts one.
  'src/script-files': { layers: ['src/core', 'src/kit'], builtins: ['node:fs', 'node:path'] },
  // The log on the disk. Gets the path of its file, so it knows no folder and no key.
  'src/audit': { layers: ['src/core', 'src/kit'], builtins: ['node:sqlite'] },
  // What a person should hear of. Told by whoever is handed in, so it knows no channel and no folder.
  'src/notices': { layers: ['src/core', 'src/kit', 'src/audit'], builtins: [] },
  // Connects the service with the gate. What is behind that is handed in.
  'src/environment': { layers: ['src/core', 'src/kit', 'src/service', 'src/broker'], builtins: [] },
  // Can open its own session, so it must have no way to a script or a secret of the operator, or to start a program.
  'src/demo': { layers: ['src/core', 'src/kit', 'src/service', 'src/broker', 'src/environment'], builtins: [] },
  // Any MCP server with tools: other projects can take it together with src/kit.
  'src/mcp/protocol': { layers: ['src/kit', 'src/wire'], builtins: [] },
  // The agent's side. It is handed one client's object and must have no way to the operator's.
  'src/mcp': { layers: ['src/core', 'src/kit', 'src/mcp/protocol'], builtins: [] },
  // What an agent, the operator's commands and the service say to each other. Never sees a socket or a service.
  'src/link': { layers: ['src/core', 'src/kit', 'src/wire'], builtins: [] },
  // The only way to a socket, and only to one on this machine. It holds keys, so it can't see who uses it.
  'src/local': {
    layers: [],
    builtins: ['node:crypto', 'node:fs', 'node:net', 'node:os', 'node:path', 'node:sqlite', 'node:timers/promises', 'node:tls'],
  },
  // The page for the browser. It is handed what to call, so it knows no service and no sign-in.
  'src/page': { layers: ['src/core', 'src/kit'], builtins: ['node:http', 'node:fs'] },
  // Runs in the browser: no module can be loaded there but this one.
  'src/page/browser': { layers: [], builtins: [] },
  // Starts the browser, and nothing else.
  'src/opener': { layers: [], builtins: ['node:child_process'] },
  // The keys for servers, and what `ssh` is told. It opens the way to a key for one run, and starts no program.
  'src/ssh': { layers: ['src/core'], builtins: ['node:crypto', 'node:fs', 'node:net'] },
  // The real secrets. Gets and gives bytes, so it knows no folder, and it can't start a program or reach a network.
  'src/vault': { layers: ['src/core', 'src/kit', 'src/ssh'], builtins: ['node:crypto'] },
  // Runs scripts. The only other place that can start a program. Who may run one was decided before.
  'src/runner': { layers: ['src/core', 'src/kit', 'src/ssh'], builtins: ['node:child_process', 'node:crypto', 'node:events', 'node:fs', 'node:fs/promises', 'node:path', 'node:stream'] },
  'src/cli': {
    layers: ['src/core', 'src/kit', 'src/wire', 'src/mcp', 'src/mcp/protocol', 'src/demo', 'src/link', 'src/local', 'src/audit', 'src/notices', 'src/opener', 'src/scripts', 'src/script-files', 'src/runner', 'src/ssh'],
    builtins: ['node:crypto', 'node:fs', 'node:path', 'node:util'],
  },
  // Of the runner only the entry knows, and it hands it in.
  'src/daemon': { layers: ['src/core', 'src/kit', 'src/page', 'src/link', 'src/local', 'src/service', 'src/audit', 'src/sign-in', 'src/scripts', 'src/vault', 'src/ssh', 'src/environment', 'src/runner', 'src/broker', 'src/cli'], builtins: ['node:crypto'] },
  // Runs any implementation from the outside, so it never sees the code under test.
  'tests/integration': {
    layers: ['tests/lib'],
    builtins: ['node:assert/strict', 'node:child_process', 'node:crypto', 'node:events', 'node:fs', 'node:http', 'node:net', 'node:os', 'node:path', 'node:stream', 'node:test'],
  },
  // What unit and integration tests share about the contracts, so it sees no code either.
  'tests/lib': { layers: [], builtins: ['node:assert/strict', 'node:crypto', 'node:fs', 'node:net'] },
};

/** The deepest folder with an entry; a new folder stands for itself, and has none. */
function layerOf(file: string): string {
  const folders = path.posix.dirname(file).split('/');
  const parents = folders.map((_, index) => folders.slice(0, folders.length - index).join('/'));
  return parents.find((folder) => Object.hasOwn(LAYERS, folder)) ?? folders.slice(0, 2).join('/');
}

/** `src/kit/json` for a file of that module, null outside src/kit. */
const kitModuleOf = (file: string): string | null => (layerOf(file) === 'src/kit' ? file.split('/').slice(0, 3).join('/') : null);

function allowed(file: ParsedFile, specifier: string | null): boolean {
  const own = layerOf(file.path);
  const layer = LAYERS[own];
  if (layer === undefined || specifier === null) return false;
  if (specifier.startsWith('node:')) return layer.builtins.includes(specifier);
  if (!specifier.startsWith('.')) return false;
  const target = path.posix.join(path.posix.dirname(file.path), specifier);
  const kitModule = kitModuleOf(target);
  if (kitModule !== null && kitModule === kitModuleOf(file.path)) return true;
  // From outside, a kit module is its index.ts; the rest of it is private.
  if (kitModule !== null) return layer.layers.includes('src/kit') && target === `${kitModule}/index.ts`;
  return layerOf(target) === own || layer.layers.includes(layerOf(target));
}

const core = (text: string) => ({ path: 'src/core/policy/sample.ts', text });
const kit = (text: string) => ({ path: 'src/kit/schema/sample.ts', text });
const cli = (text: string) => ({ path: 'src/cli/commands/sample.ts', text });

guard({
  name: 'each folder imports only what its layer allows',
  files: ['src/**/*.ts', 'tests/integration/**/*.ts', 'tests/lib/**/*.ts'],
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
    core("import { scan } from '../../kit/json/scan.ts';"),
    kit("import { parseJson } from '../json/index.ts';"),
    kit("import type { Warrant } from '../../core/policy/warrant.ts';"),
    kit("import { readFileSync } from 'node:fs';"),
    { path: 'src/service/sample.ts', text: "import { createBroker } from '../broker/broker.ts';" },
    { path: 'src/broker/sample.ts', text: "import type { Limits } from '../service/index.ts';" },
    { path: 'src/demo/sample.ts', text: "import net from 'node:net';" },
    { path: 'src/demo/sample.ts', text: "import { runScript } from '../runner/index.ts';" },
    { path: 'src/demo/sample.ts', text: "import { Vault } from '../vault/index.ts';" },
    { path: 'src/cli/sample.ts', text: "import { Vault } from '../vault/index.ts';" },
    { path: 'src/mcp/sample.ts', text: "import { Vault } from '../vault/index.ts';" },
    { path: 'src/link/sample.ts', text: "import { Vault } from '../vault/index.ts';" },
    { path: 'src/service/sample.ts', text: "import { Vault } from '../vault/index.ts';" },
    { path: 'src/demo/sample.ts', text: "import { Catalogue } from '../scripts/index.ts';" },
    { path: 'src/service/sample.ts', text: "import { runScript } from '../runner/index.ts';" },
    { path: 'src/broker/sample.ts', text: "import { runScript } from '../runner/index.ts';" },
    cli("const net = await import('node:net');"),
    cli('const any = await import(name);'),
    cli("import fs from 'fs';"),
    { path: 'src/mcp/protocol/sample.ts', text: "import type { ClientSide } from '../../core/jobs/client-side.ts';" },
    { path: 'src/mcp/protocol/sample.ts', text: "import { createTools } from '../tools.ts';" },
    { path: 'src/mcp/sample.ts', text: "import { createEnvironment } from '../environment/index.ts';" },
    { path: 'src/mcp/sample.ts', text: "import type { OperatorSide } from '../service/index.ts';" },
    { path: 'src/core/sample.ts', text: "import type { Tool } from '../mcp/protocol/index.ts';" },
    { path: 'src/link/sample.ts', text: "import { connect } from '../local/index.ts';" },
    { path: 'src/link/sample.ts', text: "import type { OperatorSide } from '../service/index.ts';" },
    { path: 'src/local/sample.ts', text: "import http from 'node:http';" },
    { path: 'src/mcp/sample.ts', text: "import { askLock } from '../link/index.ts';" },
    { path: 'src/cli/sample.ts', text: "import type { OperatorSide } from '../service/index.ts';" },
    { path: 'src/mcp/sample.ts', text: "import { readAudit } from '../audit/index.ts';" },
    { path: 'src/link/sample.ts', text: "import { readAudit } from '../audit/index.ts';" },
    { path: 'src/demo/sample.ts', text: "import { openAuditLog } from '../audit/index.ts';" },
    { path: 'src/mcp/sample.ts', text: "import { SignIn } from '../sign-in/index.ts';" },
    { path: 'src/cli/sample.ts', text: "import { SignIn } from '../sign-in/index.ts';" },
    { path: 'src/demo/sample.ts', text: "import { SignIn } from '../sign-in/index.ts';" },
    { path: 'src/audit/sample.ts', text: "import { findFolder } from '../local/index.ts';" },
    { path: 'src/mcp/sample.ts', text: "import { runScript } from '../runner/index.ts';" },
    { path: 'src/link/sample.ts', text: "import { runScript } from '../runner/index.ts';" },
    { path: 'src/runner/sample.ts', text: "import { findFolder } from '../local/index.ts';" },
    { path: 'src/page/sample.ts', text: "import type { SignIn } from '../sign-in/index.ts';" },
    { path: 'src/page/browser/sample.ts', text: "import { HTML } from '../html.ts';" },
    { path: 'src/daemon/sample.ts', text: "import { openInBrowser } from '../opener/index.ts';" },
    { path: 'src/cli/sample.ts', text: "import { openPage } from '../page/index.ts';" },
    { path: 'src/cli/sample.ts', text: "import { spawn } from 'node:child_process';" },
    { path: 'src/new-folder/index.ts', text: 'export const x = 1;' },
    { path: 'tests/integration/sample.test.ts', text: "import { main } from '../../src/cli/main.ts';" },
  ],
  good: [
    core("import { isRunning } from './end.ts';\nimport { object } from '../../kit/schema/index.ts';"),
    kit("import { valid } from './schema.ts';"),
    cli("import { terminalSafe } from '../../kit/text/index.ts';\nimport { parseArgs } from 'node:util';"),
    { path: 'src/mcp/sample.ts', text: "import type { Tool } from './protocol/index.ts';" },
    core("// import 'node:fs';\nconst text = \"import 'node:fs'\";"),
  ],
});
