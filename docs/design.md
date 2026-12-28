---
type: reference
title: Design
updated: 2026-12-28
scope: [architecture, decisions]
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
| `src/core` | nothing | none | Decisions are pure functions over plain data, so a test can replay each one and another implementation can copy them |
| `src/cli` | `src/core` | `node:fs`, `node:util` | An operator tool that reads its own package file and prints |
| `tests/integration` | nothing | what it needs to start a process | Tests any executable from the outside, so it must never see our code |

Planned, each added with the code that needs it: `src/service` (sessions, jobs),
`src/broker` (operations on targets), `src/mcp` (the agent's side). `src/mcp`
will not be allowed to import the service or the broker, because it belongs to
the untrusted side.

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
| The MCP server will be ported from the owner's agent-hub and tightened. Its schema library serves as the model for a smaller one that refuses unknown fields and needs no casts | Known code; a security boundary needs the stricter behaviour |
| While the session is locked, every well-formed request gets `locked`, whatever it names (2026-12-28) | A locked session reveals nothing about what exists |
| A refused request gets `denied` without the reason; the reason is kept for the operator (2026-12-28) | The agent can't use refusals to map the infrastructure; it can list what it may do |
| An open session stays open until its end or a lock. There is no idle lock (2026-12-28) | Agents must be able to work alone for the whole period, also when the operator is away |
| A session or warrant may have no end, but only if the operator says so; a missing end is refused (2026-12-28) | A server agent should run for months; that must never happen by omission |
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

5. [Several vaults](#several-vaults): which of the two needs is meant.

Open without a deadline: the licence (`private: true` until chosen).

## Several vaults

The owner wants vaults on different machines, servers and agents to be able to
sync. Nothing is built for it yet; this is what it has to respect.

- **Keep what syncs apart.** Warrants, policy and above all revocations should
  reach every machine quickly. Credentials should reach as few as possible: each
  copy is one more place to steal them from and one more to clean up.
- **Proposed default:** a machine holds only the credentials of its own targets,
  or asks a central provider for short-lived ones. Copying a credential to
  another machine is a decision per credential, never "sync everything".
- **Never a home-made sync protocol for secrets.** Prefer what an established
  provider offers; OpenBao is the first one to evaluate.
- **A machine that is cut off** can't hear a revocation, so its warrants need an
  end it enforces alone. This conflicts with warrants that have no end, and has
  to be settled together with question 3.
