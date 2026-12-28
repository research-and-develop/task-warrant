---
type: plan
title: The service on its own
status: complete
created: 2026-12-28
updated: 2026-12-29
scope: [service, cli, mcp, security]
related: [roadmap, design, threat-model, audit-20261228-phase-1]
---

# Plan: The service on its own

**Goal:** `twarrantd` runs apart from the agents and serves several of them at once,
each known by its own key. An agent that goes or misbehaves doesn't touch the others,
and the operator can look and lock from any terminal.
**Roadmap:** phase 2, plan 1

## Starting point

`twarrant mcp --environment demo` is everything in one process: the MCP server, the
service and the made-up servers (`src/cli/serve-mcp.ts`). When the client goes, it
locks. There is one client, `agent-01`, and nobody has to prove anything. The limits on
calls sit in the MCP server, which from now on is the agent's side.

Tried on 2026-12-28 with Node 26.15.1 on Windows and 24.16.0 in WSL:

| Question | Result |
| --- | --- |
| Who may open a Windows pipe made by Node | this account, administrators and the system; everybody else only for reading |
| Restart after a kill | Windows: works. Linux: the socket file is left and has to be removed first |
| Two starts that both remove that file | Linux: **two services run, and a lock reaches only one** |
| A connection that opens | proves nothing: it also succeeds with a suspended service or a dying pipe |
| 3,000 connections at once | Windows: all accepted, an answer takes 3 s. Linux: when the files run out, new ones are closed without a word |
| A client that never reads, 20 MB waiting | no freeze on either system |
| An SQLite file locked by the service | never two holders, free again right after a kill; of six started at once sometimes none got it |
| TLS 1.3 with a shared key over the pipe | works on both, 4 ms, with `X25519MLKEM768` and ChaCha20-Poly1305. AES-256 isn't possible with shared keys in Node. A wrong key, an unknown name and a false service all fail before anything is sent |

## Decisions

Confirmed earlier: after a restart everything is locked until the operator unlocks; it
doesn't matter who asked an agent; no service can count on a client that ends cleanly.

Confirmed on 2026-12-28:

- **The service is started by hand for now,** with `twarrantd` in a terminal of its own.
  Starting it at login belongs to the protected mode and is tried in phase 4. An agent
  never starts it: it would run in the agent's process tree and with its environment.
- **Each agent has a key.** `twarrant clients add codex` creates it, and the agent's MCP
  entry becomes `twarrant mcp --client codex`. Several sessions with one name are one
  client. The key is never sent: both sides prove with TLS that they have it.
- **An agent that goes doesn't end its jobs.** They run until their own limit, and the
  agent finds them again when it comes back. Otherwise each restart of an agent would
  throw work away.
- **Without the service the tools stay.** They say that it isn't there and work again as
  soon as it is, so an agent that runs for months survives a restart of the service.
- **`lock` and a short `status` never need a sign-in.** A lock only takes away. The
  status has numbers and no names, because an agent with a shell can ask for it too.
- **Everything is in one folder,** `~/.taskwarrant` on every system. `--data <folder>`
  names another one, which is a separate service with its own keys.

## Shape

```
agent ── stdio ── twarrant mcp --client a ──┐
agent ── stdio ── twarrant mcp --client b ──┤ local pipe  ┌ one ServiceClient per name
you ───────────── twarrant status, lock ────┴── twarrantd ┤ one summary, one lock
                              TLS, shared key             └ service ─ broker ─ demo targets
```

| Folder | May import | Built-ins | Holds |
| --- | --- | --- | --- |
| `src/wire/` | nothing | none | `LineReader`, `Outbox`, `Pace`, moved from `src/mcp/protocol`. Not in `src/kit`, which has to do without `TextDecoder` |
| `src/link/` | `src/core`, `src/kit`, `src/wire` | none | what the two sides say, and both ends of it, without a socket |
| `src/local/` | `src/kit` | `node:crypto`, `node:fs`, `node:net`, `node:os`, `node:path`, `node:sqlite`, `node:tls` | the only way to a socket: folder, keys, the lock of the service, listen and connect |
| `src/daemon/` | `src/link`, `src/local`, `src/wire`, `src/service`, `src/demo`, `src/kit`, `src/cli` | none | `twarrantd`, which connects them |

`src/cli` may also import `src/link`, `src/local` and `src/wire`, and `src/mcp/protocol`
may import `src/wire`. The entry of `twarrantd` joins the files that may use `process`.
Integration tests get `node:net`. `twarrant mcp --environment demo` stays as it is: a demo
without any setup.

## The folder and the keys

- `client-<name>.key` and `operator.key`, 32 random bytes each. A name is `[a-z0-9]`, then
  up to 31 of `[a-z0-9-]`. The folder is for this account only: mode 700, files 600,
  checked at each use; on Windows it is in the user's own folder.
- **The files are the list.** The service looks for the file at every call, so a removed
  client is out at its next one. `add` refuses a name that exists. A name that is added
  again gets a new key and finds the plans and jobs of the old one: same name, same client.
- **One service per folder:** it holds an SQLite lock on `service.lock` before it touches
  anything else. Only the holder removes a socket file. Who doesn't get the lock tries a
  few times, then says that another one runs.
- **The address** comes from the folder: a pipe named after its hash on Windows,
  `service.sock` in it on Linux. A path too long for a socket is said clearly.
- Home comes from the system, not from the environment, which agents and tests change.
- Windows and WSL are two systems, each with a service and a lock of its own.

## What the two sides say

Inside TLS, lines of strict JSON, at most 256 KiB. Internal: both ends come in one
package, and no contract promises it, except to `lock` and `status`: their two messages
**never change,** so that a new `twarrant lock` stops an old service.

- **Who:** the TLS identity, a client's name or `operator`. Nothing in a message can
  change it. The first line holds the number of the format; if it doesn't fit, the answer
  says so.
- **Then** `{ id, call, input }`, `{ id, answer }` and `{ cancel: id }`. A client has the
  calls of the [jobs contract](../../../contracts/v1/jobs.md), the operator `summary` and
  `lock`. Nothing else exists there: `clients` works on the folder, without the service.
- **Answers are checked** on the agent's side too, and whatever goes wrong there is an
  answer and never an exception.
- **Waiting for a job** happens in the service, with the same function the demo uses.
- **Limits count in the service and per name,** over all its connections: whatever runs on
  the agent's side can be left out by an agent.

**The contract grows.** `unavailable` becomes an answer of every call: the service was not
reached, nothing was done, and `reason` is `not_running`, `not_accepted` or `version`. A
`run` whose answer got lost is `unknown`: the job may be running, and the same call again
tells. If the service was restarted meanwhile, the plan is gone and nobody can tell; the
audit log of plan 2 will.

## Security

- **The attacker controls** every byte on the pipe, how many connections there are, when
  they stop reading, and everything on the agent's side, our `twarrant mcp` included.
- **Must never happen:** a client that gets another's plans, jobs or answers; a client's
  connection that can lock or see the summary; two services for one folder; a connection
  that slows, blocks or ends the service for others; a key in a message, a log, an error,
  an argument or the environment.
- **What a key is worth:** it keeps agents apart that don't look for it. A program under
  the same account can read every key here, `operator.key` included, and then lock, see
  the numbers or be another agent. The protected mode ends that for the service's own
  files. This goes into the threat model in these words.
- **Too many connections:** at most 64, 8 per name, and 16 that haven't proven who they
  are, for at most five seconds. If those 16 are full, the oldest goes, so a lock always
  gets its turn. No memory is set aside before the proof.
- **Failures stay small.** An error in one connection closes that one. An error nobody
  caught locks everything and ends the service with code 1.
- **`twarrantd` writes** where it listens before the first connection, and one line at its
  end after the lock. In between nothing, because a terminal that doesn't take text could
  freeze it.
- **Until sign-in exists,** `twarrantd` accepts `--environment demo` and nothing else.

## Tasks

- [x] **1. The pipe and the folder** (first, because it carries the most risk)
  - Files: `src/local/`, guards
  - Do: as above
  - Proof on Windows and on Linux with Node 26: ten starts at once over a file left by a
    crash, many times, never two services; a wrong key, a false service and a silent one;
    100 connections that say nothing, and a lock gets through; modes of files; the group
    and the cipher that were agreed on
- [x] **2. Two ends**
  - Files: `src/wire/`, `src/link/`, `src/mcp/tools.ts`, `contracts/v1/jobs.md`
  - Do: move the three modules; the format; `ClientSide` with answers that come later;
    waiting and limits in the service; the two new answers
  - Proof: `jobs.json` through both ends in memory; random and damaged lines; `lock` from a
    client's connection; a connection lost before, during and after `run`; another version
- [x] **3. `twarrantd`**
  - Files: `src/daemon/`, `package.json`, `src/demo/`
  - Do: locks and ends on SIGINT, SIGTERM, SIGHUP and SIGBREAK. The demo gives its warrant
    to every client that has a key when it starts.
  - Proof as processes, each with its own `--data`: two agents see only their own; one is
    killed, floods or stops reading while the other works; the service is killed and
    started again while an agent stays connected
- [x] **4. The commands**
  - Files: `src/cli/`, contracts and fixtures
  - Do: `mcp --client`, `status`, `lock`, `clients add|list|remove`; a command can take
    arguments. `lock` ends with 0 when everything is locked and warns with the number of
    jobs that did not confirm; without a service, `status` and `lock` end with 1.
  - Proof: contract cases; `mcp.json` and `jobs.json` also through the service; a lock
    during a job of another process
- [x] **5. Try to break it:** remove each check in turn; random bytes before and inside
  TLS; both real clients through the service, in `npm run clients`
- [x] **Docs:** contracts, design, threat model with the pipe as a new way in, `README.md`
- [x] **Roadmap review:** pending plans and phases checked against what was learned

## Not in this plan

- The rest of phase 2: the audit log (plan 2), sign-in and `unlock` (plan 3), notices
  (plan 4). After a `lock`, or after its eight hours, the demo opens again only when the
  service is started again.
- Warrants that the operator writes: with `unlock`, plan 3
- Connections from another machine. TLS is there, the rest isn't thought through
- Starting at login, another account for the service: phase 4

## Changes while building

- **At the door:** 64 places instead of 16, and one more set for each name whose key was
  asked for. With 16, most locks failed against a flood; with 64, none did.
- **Connections:** 16 per agent, 128 for all agents. The operator is never turned away.
- **`lock` has no limit on calls** and tries for 30 seconds. It says "nothing to lock"
  only if nobody is there at all.
- **A kept TLS session** lets a client in on Linux without its key being asked for. Such
  a connection has no name and is closed.
- `src/daemon` and `src/cli` may import `src/core`, for the waiting they share.
- The integration tests need no `node:net`. The floods run in `tests/unit`, where a test
  can hold a key.
- The operator's two messages may get more fields, but never lose or change one.

## Review notes

- **Round 1, all angles, with tests on both systems:** limits have to count in the
  service; a file left by a crash; the service answers before a client trusts it.
- **Round 2, a reviewer that had not written the plan:** 12 findings, all taken up. The
  main ones: two services after a crash on Linux; a key handed to whoever answers on the
  pipe; "operator" was only a word that anybody could say; a lost `run` would have been
  reported as not started; a flood could keep the lock out; a new version could not have
  locked an old service.
- **Round 3, the answers tried out:** the SQLite lock and TLS with a shared key replace a
  file check and a home-made proof, which the [brief](../../project-brief.md) forbids.
  An unknown name must fail like a wrong key; the first try told them apart.
- **After building, another reviewer read the code:** 5 findings, all fixed. Asking for the
  status in a loop kept a lock out; a hanging service was reported as absent; with
  `NODE_TLS_REJECT_UNAUTHORIZED=0` a certificate would have passed for the key; a
  waiting lock could lose its answer; an agent could take the second answer after
  `unknown` for the first.
- **Each protection removed in turn,** over 120 changes: 30 of the first 111 went
  unnoticed, which led to more tests. Now two do, and both protect twice.
- **Random bytes** for nine seconds, before and inside TLS, on both systems: nothing
  uncaught, and another agent was served all the while.
- **Claude Code and Codex** at the same time through one service: 15 of 15 checks.
- **Found beside the way:** `JSON.parse` in Node 24.13.0 and 24.16.0 sometimes returns a
  wrong key when keys contain escaped characters. 24.24.0 and 26.15.1 don't.
- **Not tried:** another account on the same computer; what Windows does when the
  terminal is closed. A service that dies without locking takes the demo's jobs with it,
  so this matters from phase 3 on.

**Confirmed** by the owner on 2026-12-28, all six decisions.
