---
type: reference
title: Development
updated: 2026-12-29
scope: [tooling, testing]
related: [design, wiki-conventions]
---

# Development

## Tests

`npm test` builds and then runs `scripts/test.ts`, which uses Node's own test
runner on the TypeScript files. To run a part, name a piece of the path:
`npm test -- guards`, or without a build `node scripts/test.ts terminal-safe`.

Node's runner reports success when nothing matched, when a file contains no
tests and when tests are skipped. `scripts/test.ts` fails in each of those cases, and
when a `describe` block breaks before its tests. It has tests of its own.

| Suite | Tests | Sees |
| --- | --- | --- |
| `tests/unit` | one module at a time, from source | our code |
| `tests/integration` | the compiled executable, started as a process | only its input and output |
| `tests/guards` | [repository rules](#guards) | the files |

- Table-driven where the logic is pure. Every bug fix adds a named test.
- Say which kind of proof a result is: in-process, subprocess, or a real client.
- No skipped tests, no real network, no real credentials, no fixed waiting times.

## Contracts

`contracts/v1/` describes public behaviour in words, `tests/fixtures/v1/` in
cases, and a `*.contract.test.ts` in `tests/integration/` runs the cases. The
three change together. The `jobs` and `mcp` cases also run in-process, where a mistake
is easier to find; `tests/lib/` holds what both runs share. In-process, and in `twarrant mcp --environment demo`, the
scripts are made up (`src/demo/scripts.ts`). Through a service they are those of `tests/fixtures/v1/scripts/`, trusted and really run. A test
compares what both say of themselves. The runner accepts any
trusted executable:

```sh
TWARRANT_TEST_COMMAND='["/path/to/twarrant"]' TWARRANTD_TEST_COMMAND='["/path/to/twarrantd"]' node scripts/test.ts contract
```

## Real clients

`npm run clients`, after a build, starts a service in a folder of its own, unlocks it as a
person would, connects Claude Code and Codex with it at the same time if they are
installed, and checks what they send: a report, a cancelled job, a failure, a refusal, a job that needs permission, a client that is killed, and whether the audit
log tells the same. Each also writes a new script for a server and is told no more than the name TaskWarrant; `twarrant scripts` then says whether it
could be trusted. For that both get a shell, in an empty folder. It takes about two
minutes, uses your quota with both, and depends on a model, so it is not part of
`npm run check`. Run it after a change to the tools or the protocol.

It judges the recorded messages, never the words of the model. It neither reads nor
changes your settings of the clients, and deletes the recordings.

## The library

`npm run library` runs the scripts of `library/` on throwaway servers: a container for each system and script, in which the system really starts, with systemd or OpenRC. It needs Docker and the network
and takes about six minutes, most of it for updates of Ubuntu, so it is not part of `npm run check`. Run it after every change in `library/` or of the block for a new user.
`npm run library -- alpine-3 secure-logins` takes only these. The cases are in `scripts/lib/library/`, the systems in `scripts/lib/test-servers.ts`. It removes its containers and keeps the images, called
`twarrant-library`, for the next time. `tests/unit/library/` checks without Docker what can be checked here.

## Checks on GitHub

`.github/workflows/check.yml` runs `npm run check` on Windows and Linux for every push. A failed
test is also a note on the run, which can be read without a login.

## CLI commands

One file in `src/cli/commands/`, one entry in its `index.ts`. A command writes
only through `CliIo`, which escapes terminal control characters, and returns an
exit code from `src/cli/exit-code.ts`. One that asks a person runs in `withPerson` from
`src/cli/person.ts`, which gives the terminal back whatever happens.
What a person should type next is printed with `ownCommand`, alone on its line, so that it can
be copied and works in every folder. Labels stand in one column. Only a command that speaks a protocol uses
`Stdio`, the raw bytes. Add the command and its cases to the
[contract](../contracts/v1/cli.md).

## Modules

Read [design](design.md#modules) first. A module that knows nothing
about TaskWarrant is a folder in `src/kit/` with an `index.ts`; it imports nothing
outside itself. What runs a script implements `src/broker/runner.ts`: `src/daemon/script-runner.ts` does it for the service, and only
there is it joined with `src/runner/`, so nothing else that agents reach can start a program.

Tests of the pipe use `tests/unit/local/support.ts`, those of what is said over it
`tests/unit/link/support.ts`, which joins both ends without one. Every test has a data
folder of its own and never touches the usual one.

Tests with a question to a person: `tests/integration/lib/person.ts` types into a real
terminal, through `winpty` from Git for Windows or `script` on Linux, and shares no code with
the product. `tests/unit/daemon/sign-in.support.ts` answers the same questions without one.
Each test takes about a second. A code works once, so a person who signs in a third time
takes a recovery code.

Tests of the page: `tests/integration/lib/browser.ts` steers Chrome, Chromium or Edge without a
window, over the browser's own protocol. So `npm run check` needs one of them;
`TWARRANT_TEST_BROWSER` can name one that lies elsewhere. `tests/unit/sign-in/authenticator.ts` is
a passkey in software that can also answer wrongly. A test never uses the usual port, which may
belong to your own service, and never opens your browser.

Tests of the audit log use `tests/unit/audit/support.ts`: small limits, a file of their
own, and a way to change it as another program could.

Tests of the service use `tests/unit/service/fakes.ts`: its time moves only when
the test says so, and its target answers only when told to.

## Guards

There is no linter. A repository rule is a test in `tests/guards/`:

| Guard | Holds |
| --- | --- |
| `ambient-authority` | no network, code loading or built-ins without an import; `process` only in the entries and the output seam |
| `bounded-loops` | every loop has an end condition |
| `docs-frontmatter` | docs are named, filed and labelled by the [wiki conventions](wiki-conventions.md) |
| `docs-index` | the generated [index](README.md) lists every document as it is now |
| `docs-links` | relative links and anchors in Markdown resolve |
| `layering` | each folder imports only what [its layer](design.md#layers) allows; a kit module stands alone |
| `module-state` | no mutable state at module level |
| `no-skipped-tests` | no skipped, focused or to-do tests |
| `pure-core` | `src/core` and `src/kit` have no clock and no randomness |
| `repository` | no source file is ignored by git, no test is outside a suite, this table is complete, the contract lists the real exit codes |
| `roadmap-review` | a complete plan has its [review](roadmap.md#after-each-plan) in the roadmap |
| `size-budget` | 250 lines per file, 400 per test file, 60 per function |
| `skills` | each skill has a matching Claude Code stub |
| `terminal-output` | only the output seam writes to stdout and stderr |
| `toolchain` | exactly the reviewed packages, pinned; install rules and Node versions agree |
| `type-safety` | no casts, `!`, `any` or silenced type errors in `src/` |
| `workflows` | the checks on GitHub read only, use pinned actions and know no secret |

A rule about code uses `guard()` from `tests/guards/lib/rule.ts`. It reads the
syntax tree, so comments and strings never count, and it needs bad and good
samples that prove the rule bites. Its message says what to do instead. An
exception names the file and the reason, and fails once it is no longer needed.

Guards catch mistakes. They are no protection against someone who sets out to
get around them.

## Dependencies

No runtime packages. Development needs three, reviewed on 2026-12-24:

| Package | Version | Licence | Why |
| --- | --- | --- | --- |
| `typescript` | 7.1.2 | Apache-2.0 | compiler, and parser for the guards; brings one binary package per platform |
| `@types/node` | 26.6.12 | MIT | types of Node's built-ins |
| `undici-types` | 8.9.0 | MIT | required by `@types/node` |

To add or bump one: write down why, read what it brings, then change
`package.json`, the lockfile, `REVIEWED` in `tests/guards/toolchain.test.ts` and
this table together. `.npmrc` blocks install scripts, Git and URL dependencies,
and versions younger than seven days. TypeScript 7.1.2 was seven hours short of
that when it was installed, with a one-time `--min-release-age=6`.

**Node:** `.nvmrc`, `engines`, `devEngines` and `MIN_NODE_MAJOR` move together.
Users need Node 26; working on the code needs the version in `.nvmrc` or a later 26.
