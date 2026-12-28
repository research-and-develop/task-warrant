---
type: plan
title: Real clients and threat model
status: complete
created: 2026-12-28
updated: 2026-12-28
scope: [mcp, security, tooling]
related: [roadmap, design, plan-20261228-mcp-server]
---

# Plan: Real clients and threat model

**Goal:** Claude Code and Codex are shown to work with the demo by a check anyone can
repeat, every check also runs on Linux with Node 26, and it is written down who could
attack TaskWarrant, what stops them today and what doesn't yet.
**Roadmap:** phase 1, plan 4. It closes the phase.

## Starting point

The demo works with Claude Code in single runs by hand. All tests ran on Windows with
Node 26.15.1; in WSL only the process tests, with Node 24. What is protected and what
isn't is spread over `docs/design.md`, the brief and three plans.

Recorded on 2026-12-28 on Windows, with a program between client and server that writes
down every message:

| | Claude Code 2.1.358 | Codex 0.180.0 |
| --- | --- | --- |
| Protocol | 2026-07-28 | 2026-07-28 |
| Our order of work | followed without help | followed; sends calls 1 to 3 ms apart |
| Waiting in `twarrant_jobs_status` | waits the ten seconds | waits the ten seconds |
| Its own tokens in our environment | yes, `CLAUDE_CODE_MESSAGING_TOKEN` | none seen |
| At the end | closes our input; we end with code 0 | we saw no closed input before the recorder was gone; no process was left |
| Asks a person first | as the user's settings say | before every tool that doesn't say it is harmless |

The last row is a real obstacle: in `codex exec`, where nobody can be asked, every
call was refused. Tried with MCP's tool annotations:

- `readOnlyHint` on the list, plan and status, and "not destructive" on cancel: these
  run without a question, and `twarrant_jobs_run` is still asked about.
- With `mcp_servers.<name>.tools.twarrant_jobs_run.approval_mode="approve"` in Codex,
  set by the user, everything runs.

## Decisions

Confirmed by the owner on 2026-12-28:

- **Tools say honestly what they do.** List, plan and status are read-only, cancel is
  not destructive, and `twarrant_jobs_run` says nothing: today it only reads, but the
  same tool will later start changes. So Codex asks before each run until the user
  allows it in Codex. The alternative, calling it harmless, is more convenient and
  would one day be false.
- **Automatic checks on GitHub,** on Windows and Linux, for every push. That replaces
  the Linux container planned earlier: less code of ours, and nobody can forget it.
  The results are public, like the repository. The workflow can only read, holds no
  secret, and uses GitHub's own actions, pinned by commit.
- **The check with real clients is started by hand,** with `npm run clients`. It needs
  the clients to be signed in, uses their quota and depends on a model, so it is not
  part of `npm run check`.
- **An independent audit ends the phase.** A reviewer that didn't write the code
  attacks it along the threat model, before phase 2 adds sign-in on top.

## Threat model

`docs/threat-model.md`, written for the operator who asks "what can go wrong if I use
this?". Three parts:

1. **What is protected:** credentials, targets, the operator's decision, the record of
   what happened.
2. **Who attacks,** and what they hold: an agent misled by something it read; a
   hostile client that sends anything; another program under the same account; a
   target that lies; a stolen or tampered package; the operator in a hurry.
3. **One table of attacks:** what stops it now, with a link to the test that shows it;
   what is left; which phase closes it.

Three rules for it:

- Nothing counts as stopped without a test. Everything else says "not yet" and names
  a phase, or "never" and says why.
- What a model does or refuses never counts as protection.
- It says plainly what the demo and the [simple mode](../../design.md#local-vault) can't
  do: a program under the same account, an agent with a shell included, can read and
  change whatever that account can.

Already known and to be placed: a client that floods the journal; one that stops
reading; tokens a client passes on in our environment; text from a target that gives
the agent orders; a permit that can't leave its process; a client that is killed, so
that nothing gets a chance to lock.

## Tasks

- [x] **1. Annotations**
  - Files: `src/mcp/protocol/tool.ts`, `src/mcp/tools.ts`, `contracts/v1/mcp.md`,
    `tests/fixtures/v1/mcp.json`
  - Do: as decided above
  - Proof: the fixture has them in full; Codex asks only about `twarrant_jobs_run`
- [x] **2. Checks on GitHub**
  - Files: `.github/workflows/check.yml`, `.gitignore`, a guard
  - Do: `npm ci` and `npm run check` on Windows and Linux with the version in `.nvmrc`;
    `permissions: contents: read`; checkout leaves no token behind. The guard refuses an
    action that isn't GitHub's own or isn't pinned to a full commit id, and any use of
    a secret.
  - Proof: both runs green, seen on GitHub; the tests that WSL couldn't run are among
    them
- [x] **3. Check with real clients**
  - Files: `scripts/clients.ts`, `scripts/lib/`, `package.json`
  - Do: start each installed client in an empty folder, with only the demo connected
    and without the user's configuration, through a recorder. It judges the recorded
    messages, not the words of the model, prints the client's version and one line per
    case, and stores no recording. A client that isn't installed is "not checked",
    never passed.
  - Cases: a report from `web-01`; `slow-01` cancelled while a call waits; `broken-01`
    and a target that isn't allowed; the client killed while a job runs, after which
    no process of ours is left; Codex without the setting, where nothing may run
  - Proof: a run with both clients, its result in this plan; the recorder and the
    judging have tests with made-up recordings, one of them a failure
- [x] **4. Threat model**
  - Files: `docs/threat-model.md`
  - Proof: every "stopped" links to a test, which `docs-links` keeps true; every attack
    in the brief's section 3 has a row
- [x] **5. Audit of phase 1**
  - Files: `docs/audits/202612/`, with the `wiki-audit` skill
  - Do: an independent reviewer gets the code and the threat model, not our opinion.
    Serious findings are fixed here, each with a test; the rest get a phase.
  - Proof: the audit is `resolved`, or what is open has a place in the roadmap
- [x] **Docs:** how to connect Claude Code and Codex in `README.md`, with the one Codex
  setting and what it means; design decisions; `docs/development.md`
- [x] **Roadmap review:** phase 1 closed against its "done when"; phase 2 split into
  plans together with the owner

## Security

- **New here:** a workflow that runs code from the repository, and a script that
  starts other programs. Neither is in the package that users install.
- **Must never happen:** a secret or a write permission in the workflow; a change to
  the user's settings of Claude Code or Codex; switching off a client's own
  protection, such as `--dangerously-bypass-approvals-and-sandbox`; environment
  values in what the script prints.

## Not in this plan

- A locked session seen by a real client: phase 2 brings the real `lock`. In-process
  tests cover the answer.
- Other clients: when somebody uses one
- What a killed client means for a service that others share: phase 2. It must notice
  by itself and can't count on a clean end.

## Changes while building

- 2026-12-28: cancel also says that it reaches nothing outside (`openWorldHint` false).
  Without that Codex still asked about it. The check with real clients found it.
- 2026-12-28: two reviewers instead of one, each with half of the code. The report is
  [the audit of phase 1](../../audits/202612/audit-20261228-phase-1.md): 19 findings, 1 of
  them high, none gives authority or a secret away.
- 2026-12-28: the test runner has tests of its own, after the audit found that it could
  pass although tests had not run.
- **Result with real clients,** `npm run clients` on Windows: Claude Code 2.1.358 passes 7
  of 7, Codex 0.180.0 passes 8 of 8, in about half a minute. Neither sent
  `notifications/cancelled`. Claude Code closes our input at the end; Codex doesn't, and
  its end couldn't be recorded, but no process of ours was left.
- **Result on GitHub:** Windows and Linux green with Node 26.15.1, including the two
  tests that WSL couldn't run.
- Each fix was undone in turn, 31 changes; the tests noticed all but three about the
  clock, for which tests were added.

## Review notes

- **Round 1, claims tried out:** three rounds with real clients instead of assumptions.
  They changed the plan: Codex refuses our tools as they are, which no test of ours
  could have shown.
- **Round 2, all angles:** calling `twarrant_jobs_run` harmless was dropped, because a
  hint that is false later is worse than a question now; the check judges messages
  and not a model's words; a missing client can't pass; the Linux container gave way
  to GitHub, since a container started by hand would be forgotten.
- **Round 3:** nothing new. The lockfile already lists the Linux compiler, so `npm ci`
  needs no change.
- **Not known yet:** whether a real client sends `notifications/cancelled`, and how
  Codex ends a server exactly. Task 3 records both. Whether Actions are switched on for
  the repository; task 2 shows it.

**Ready.** The owner confirmed the four decisions on 2026-12-28.
