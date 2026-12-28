---
type: reference
title: Design
updated: 2026-12-28
scope: [architecture, decisions, modules]
related: [project-brief, roadmap, development, plan-20261228-contract-and-decisions]
---

# Design

The decisions behind TaskWarrant and their reasons. The requirements are in the
[project brief](project-brief.md); this document records what was decided on top
of it.

## Shape

One codebase, one language, one release: a modular monolith in strict
TypeScript. The brief separates [trust boundaries](project-brief.md#3-trust-boundaries-and-data-flow)
by process and operating-system identity. Folders alone isolate nothing; they
keep the code ready for that split.

## Layers

What each folder may import. `tests/guards/layering.test.ts` enforces the table,
and a new folder under `src/` fails until it has an entry there.

| Folder | May import | Node built-ins | Why |
| --- | --- | --- | --- |
| `src/kit` | nothing, not even another module of the kit | none | [Reusable modules](#modules): another project can take one folder alone |
| `src/core` | `src/kit` | none | Decisions are pure functions over plain data, so a test can replay each one and another implementation can copy them |
| `src/cli` | `src/kit` | `node:fs`, `node:util` | An operator tool that reads its own package file and prints |
| `tests/integration` | nothing | what it needs to start a process | Tests any executable from the outside, so it must never see our code |

Planned, each added with the code that needs it: `src/service` (sessions, jobs),
`src/broker` (operations on targets), `src/mcp` (the agent's side). `src/mcp`
will not be allowed to import the service or the broker, because it belongs to
the untrusted side.

## Modules

The pattern is **ports and adapters, put together in one place**. Extending
TaskWarrant means adding a folder and one line that lists it.

- **Port:** a small interface that says what the product needs, such as "tell the
  operator something" or "fetch this credential". It belongs to the side that uses it.
- **Adapter:** a module that fulfils a port in one way: Telegram, e-mail, OpenBao,
  a fake for tests. Adapters don't know each other.
- **One place that connects them:** the entry file of each program creates the
  adapters and passes them on. Nothing else chooses one.

The usual patterns, and what we use them for:

| Pattern | Here |
| --- | --- |
| Dependency injection | yes, as plain function arguments; no container |
| Factory | yes: `createX(what it needs)` returns the module |
| Strategy | yes: two adapters of one port are exactly that |
| Decorator | as a function that wraps a port, for example with a time limit. Not the `@` syntax, which Node can't run without a compiler |
| Observer | for notices only. A lost notice must never change a decision, so the audit log and locking are direct calls that can fail |
| Composition | always; classes don't inherit from each other |

**What can't be plugged in:** the decision, the permit and later the audit log.
A module can offer an operation or a channel, but never allow something.

**No loading at run time.** Modules are listed in the source and reviewed. A
folder that is searched for plugins would let anyone who can write a file there
run code beside the credentials.

**A port is written with its first adapter,** not before: with nothing to fulfil
it, its shape is a guess.

`src/kit` holds what knows nothing about warrants: `json` (strict parsing),
`schema` (checks and JSON Schema) and `text` (safe terminal output). Others use a
module only through its `index.ts`. They become packages of their own when a
second project needs one. Guard: `layering`.

## How a request is decided

`decide` in `src/core/policy/decide.ts` is the only place that says yes. The
order of its questions is in the
[contract](../contracts/v1/host.disk_usage.md#decision), and it is what a refused
client can learn that sets it: format first, because that is public; then the
session; then the warrant, before the arguments are explained.

- A warrant is a list of allowances: one operation, its targets and, for every
  argument, the allowed values. One allowance must cover the whole request.
- The client gets the status. The reason is a separate value for the operator.
- An allowed request gets a **permit**, the only thing the broker will accept. It
  holds the checked values, is frozen, and a copy of it is not a permit. That
  protects against our own mistakes, not against hostile code in the process.

## Words

| Word | Means |
| --- | --- |
| **session** | the operator's permission for agents to work now. It is *open* or *locked* |
| **warrant** | a grant for one client: named operations on named targets, until a given end |
| **vault** | where the real credentials are kept. It is *sealed* or *unsealed*, never "locked", and the session does not change that |

A session is locked before the first unlock, after `twarrant lock`, when its end
has passed and after the service restarts. A sealed or unreachable vault does
not lock the session: the job is allowed and then fails.

## Decisions

Confirmed with the owner on 2026-12-24, unless marked *default*: a default was
chosen while building and can be changed cheaply.

| Decision | Reason |
| --- | --- |
| Node 26 LTS, installed through fnm, pinned in `.nvmrc` | LTS, and its permission model can deny the network |
| TypeScript 7.1 from the start | Fast enough to check everything every time; its parser API runs the guards |
| No third-party runtime packages; three reviewed development packages | Smallest supply chain; see [Dependencies](development.md#dependencies) |
| MCP tools carry the prefix `twarrant_`: `twarrant_operations_list`, `twarrant_jobs_plan`, `twarrant_jobs_run`, `twarrant_jobs_status`, `twarrant_jobs_cancel` | A harness shows tools of many servers side by side |
| The MCP server will be ported from the owner's agent-hub and tightened | Known code; a security boundary needs the stricter behaviour |
| While the session is locked, every well-formed request gets `locked`, whatever it names (2026-12-28) | A locked session reveals nothing about what exists |
| A refused request gets `denied` without the reason; the reason is kept for the operator (2026-12-28) | The agent can't use refusals to map the infrastructure; it can list what it may do |
| An open session stays open until its end or a lock. There is no idle lock (2026-12-28) | Agents must be able to work alone for the whole period, also when the operator is away |
| A session or warrant may have no end, but only if the operator says so; a missing end is refused (2026-12-28) | A server agent should run for months; that must never happen by omission |
| A malformed request is `invalid`, locked or not (2026-12-28) | It reveals only the published format |
| One allowance of one warrant must cover the whole request (2026-12-28) | Two grants together could permit what nobody granted |
| A schema module of our own instead of a port (2026-12-28) | It refuses unknown fields and needs no casts |
| [Ports and adapters](#modules), listed in the source (2026-12-28; the owner asked for modules, the pattern is a *default*) | New features plug in without touching the decision |
| `src/cli/` is a folder with one file per command | Commands will grow; small modules are a standing rule |
| Repository rules are tests over the syntax tree, no linter (*default*) | No extra packages, and a rule can explain itself and prove that it bites |
| `node:test`, compiled with plain `tsc`, no bundler (*default*) | The packed files map one to one to the sources, which makes them reviewable |
| Contracts and fixtures are plain Markdown and JSON, checked by a runner that takes any executable (*default*) | A later Go version could be held to the same tests |

## Changes to the brief

| The brief says | Now |
| --- | --- |
| `src/cli.ts` | `src/cli/` |
| Tools `operations_list`, `jobs_plan`, … | the same with `twarrant_` in front |
| 30-minute operator idle lock | none |
| Eight-hour hard maximum for a session | the default; the operator may choose another end, or none |
| Compiled tests under `dist/tests/` | Node runs the TypeScript tests directly; only `src/` is compiled |

## Open decisions

The first two are the owner's and block [phase 4](roadmap.md#phases), the first live
target ([brief, section 6](project-brief.md#6-quantum-resistant-encryption-policy)):

1. Is a hybrid key exchange (classical and post-quantum together) acceptable?
2. Must signatures be post-quantum too? Ordinary passkeys could not meet that.

Before phase 2:

3. After a restart everything is locked. Must a server agent whose session has no
   end wait for a person then, or may it resume by itself?
4. When a colleague asks an agent for something, does it matter who asked? Either
   every colleague may use what the agent may do, or each has rights of their own.

Before the first live target:

5. [Shared vaults](#shared-vaults): is the split into history and values right, and
   may only the operator's keys add entries?

Before Telegram:

6. [Unlocking](#telegram): is a request by message plus password and passkey on the
   sign-in page right, or must it work with the phone alone?

Open without a deadline: the licence (`private: true` until chosen).

## Shared vaults

The owner's direction (2026-12-28): several machines share the same credentials
without a central server, along the lines of a simple blockchain that can be
changed. Nothing is built yet. This is the proposal to start from.

**What we take from a blockchain:** every machine holds the whole history, each
entry is signed and contains the hash of the one before, so nobody can quietly
change or drop one. **What we leave out:** mining, voting and strangers. Only
the operator's keys may add entries; machines and agents check and read them.

**The secret itself never goes into the history.** A history that can't be
changed would keep every old password for ever, on every machine.

| Part | Holds | When a secret changes |
| --- | --- | --- |
| history, on every machine | "secret X is now version 4, ends on this date, is for machines A and B", revocations, warrants | a new entry replaces the older one |
| values, only on the machines named | the secret, encrypted for each of those machines | the new value arrives, the old one is deleted |

- A machine gets only the credentials it needs. Each copy is one more place to
  steal them from, and one more to clean up.
- Removing a machine means changing the secrets it had: it may have kept them.
- A machine that was cut off can hold an old history without knowing it. It
  needs a limit on how long it works without hearing from another one. This has
  to fit with warrants that have no end.
- No cryptography of our own: an established encryption format and signature
  scheme, chosen together with open decisions 1 and 2. OpenBao is still compared
  first, because it may already do enough.

**Every secret has an end**, a date or `never`, under the rule sessions follow:
leaving it out is refused. The operator is told before the date.

## Telegram

Wanted as a way to get notices and to control sessions from anywhere. It needs
no package, only HTTPS requests, and no open port: the bot asks Telegram for new
messages. It does add a company that must be reachable and trusted.

Telegram encrypts bot chats only between each side and its servers, not from end
to end ([FAQ](https://telegram.org/faq), read 2026-12-28). So whoever controls
Telegram, the operator's account or the bot's token can read the chat and write
in it. An agent on a desktop where Telegram is signed in can do so too. From
that follows, as a proposal:

| Action | Over Telegram | Why |
| --- | --- | --- |
| notices: a secret ends soon, a session was opened, a job failed | yes, without names of targets or secrets | useful, and little is lost if read |
| lock | yes, at once | a forged lock only stops work |
| unlock | the request only; it takes effect after password and passkey on the sign-in page | a forged unlock would give away everything |
| secrets, passwords, codes | never | they would stay in the chat |

The bot's token is a secret like any other. The module that talks to Telegram
runs as a process of its own, so the service that decides needs no network.
