# TaskWarrant: agent instructions

TaskWarrant lets an AI agent run reusable scripts against infrastructure under
time-limited grants (**warrants**) on named targets. A
trusted service checks every call and keeps the credentials. TypeScript 7, Node
26, no third-party runtime packages.

**Now:** `twarrantd` decides, runs trusted scripts for agents on servers from an encrypted vault, and keeps sessions. It
starts locked. Agents reach it with `twarrant mcp --client <name>`, which serves an MCP
client five tools; the operator has `twarrant setup`, `unlock`, `lock`, `status`, `notices`, `audit`, `servers`, `secrets`, `backup`, `restore`, `scripts`, `trust`, `untrust`, `try`,
`clients`, `password` and `second-factor`, and signs in there or on a page at `localhost`. What comes next: [`docs/roadmap.md`](docs/roadmap.md).

This file holds only what every task needs. The detail is in `docs/`.

## Finding things

- Every document, with its status and topics: [`docs/README.md`](docs/README.md).
- Search first, then read only the lines you need. For a long doc, list its
  headings (`grep -n '^#'`) and read one section.
- Why something is the way it is: [`docs/design.md`](docs/design.md). What the
  product must do: [`docs/project-brief.md`](docs/project-brief.md).

## Read before you act

**Before an action in this table, open what it names, every time, even for a
small change.** Its rules are not repeated here. Already read it in this
session? No need to read it again.

| Before you… | Read |
| --- | --- |
| add a folder under `src/`, or an import from a new layer or built-in | [`design`](docs/design.md#layers) |
| add a module, a port or an adapter, or something other projects could use | [`design`](docs/design.md#modules) |
| change what a user or client sees: commands, output, exit codes | [`contracts/v1/`](contracts/v1/cli.md) and [`development`](docs/development.md#contracts) |
| write a script that TaskWarrant is to run | [`scripts`](contracts/v1/scripts.md) |
| change something in `library/` | [`design`](docs/design.md#the-library) and [`development`](docs/development.md#the-library) |
| add a CLI command | [`development`](docs/development.md#cli-commands) |
| write or change a test | [`development`](docs/development.md#tests) |
| add or change a guard | [`development`](docs/development.md#guards) |
| add, bump or remove a package, or change the Node version | [`development`](docs/development.md#dependencies) |
| add a tool, an adapter, a channel or another way in | [`threat-model`](docs/threat-model.md) |
| touch sessions, policy, trusted scripts, secrets or encryption | the matching section of the [`brief`](docs/project-brief.md#3-trust-boundaries-and-data-flow) and [`design`](docs/design.md) |
| start or finish a plan | [`roadmap`](docs/roadmap.md#after-each-plan) |
| write a plan, an audit or a reference doc | skills `wiki-plan`, `wiki-audit`, `wiki-doc`; [`wiki-conventions`](docs/wiki-conventions.md) |
| add or change a project skill | [`wiki-conventions`](docs/wiki-conventions.md#skills): edit `.agents/skills/` only |

## Layout

```
contracts/v1/   public behaviour, independent of the implementation
src/kit/        reusable modules that know nothing about TaskWarrant: json, schema, text, diff, hide, time, qr
src/core/       pure logic: jobs/, journal/, operator/, scripts/, servers/, policy/ (decide.ts is the only place that says yes)
src/wire/       lines, outbox and pace: for both sides of a connection
src/service/    sessions, plans, jobs, the list of scripts; the operator's side and one side per client
src/scripts/    which scripts are trusted, with their copies; script-files/ finds them in a repository
src/audit/      the audit log on the disk: its writer and its reader
src/notices/    what of the log a person should hear, and when; knows no channel
src/sign-in/    password, codes, passkeys and the sealed file; no folder and no connection
src/page/       the page at localhost: listener, rules for requests, HTML; browser/ runs in the browser
src/opener/     starts the browser, and nothing else
src/runner/     runs a script and ends all that it started; the only other place that can start a program
src/ssh/        keys for servers, what signs with them, and the settings of `ssh`
src/vault/      servers, logins and secrets, encrypted; no folder and no network
src/broker/     the gate in front of the scripts, and the port for what runs them
src/environment/ the one place that connects broker and service
src/demo/       two servers that are only names, and made-up scripts
src/mcp/        the agent's side: the five tools; protocol/ is an MCP server for any tools
src/link/       what agents, the operator's commands and the service say to each other; both ends, no socket
src/local/      the data folder, the keys and the encrypted pipe: the only way to a socket but the page. other-folder.ts is for the backup, and only for commands
src/cli/        the `twarrant` executable: index.ts (entry), main.ts, io.ts, stdio.ts, commands/
src/daemon/     the `twarrantd` executable: connects everybody who comes with the service
tests/          guards/ (repo rules), unit/, integration/ (the compiled CLI from outside), lib/, fixtures/v1/
library/        scripts that come with TaskWarrant; server/ holds their parts that run on a server, for plain sh
scripts/        build, test, smoke, clients, library
docs/           design, roadmap, development, wiki conventions, brief, plans/, audits/
tmp/            untracked scratch space
```

## Commands

```sh
npm run check       # everything below; must be green before work is done
npm run typecheck   # src/core and src/kit without Node's types, the page's script, then everything
npm test            # build, then all tests; one part: npm test -- guards
npm run docs:index  # after changing a document: writes docs/README.md
npm run smoke       # after a build: pack, install offline elsewhere, run
npm run library     # by hand: library/ on throwaway servers of nine systems; needs Docker
npm run clients     # after a build, by hand: a service with real clients; uses the owner's quota
```

npm only, never pnpm or yarn.

## Rules that always apply

- **Deny by default.** A missing, unknown or malformed value never grants
  anything. Refuse duplicate JSON keys, unknown fields and oversized input.
- **No live access.** No real infrastructure, credentials or secrets anywhere in
  this repo, tests included. Only the owner adds a real server, on their own computer. Test data is synthetic, and
  tests for `ssh` use the server in `tests/lib/ssh/`.
- **The agent side can't approve.** Never give an MCP tool, or anything an agent
  can reach, a way to unlock, approve, or change policy.
- **Never leak through an error.** A client gets a stable code and a safe
  message, never the raw error, a path or a secret. Someone else's id is
  answered exactly like one that doesn't exist.
- **Untrusted text is escaped before a person sees it.** Write through `CliIo`.
  Guard: `terminal-output`.
- **`src/core` and `src/kit` are pure.** Time, identity and randomness are arguments. Guards:
  `pure-core`, `layering`, and `tsconfig.core.json`.
- **No casts in `src/`.** A value gets its type from the check that proves it.
  Guard: `type-safety`.
- **No third-party runtime packages.** Guard: `toolchain`.
- **Small, reusable modules.** 250 lines per file, 400 per test file, 60 per
  function. A helper needed twice moves to a shared module. Guard: `size-budget`.
- **Nothing is declared before it works:** no option, type, error code or folder
  for later.
- **There is no linter: repo rules are guard tests.** A new rule is a new guard.
- **`.gitignore` is an allowlist.** A new kind of file needs a `!` line.
- **Commit and push only when asked.** Conventional Commits.

## Style

Two spaces, single quotes, kebab-case file names, `.ts` in import paths. A
comment says why, not what. Error messages say how to fix the problem.
