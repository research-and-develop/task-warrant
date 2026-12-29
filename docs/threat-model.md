---
type: reference
title: Threat model
updated: 2026-12-29
scope: [security]
related: [audit-20261228-phase-1, design, project-brief, roadmap, plan-20261228-real-clients-and-threat-model]
---

# Threat model

What can go wrong when an agent works through TaskWarrant, what stops it today, and
what doesn't yet. It describes the code as it is: **a demo with made-up servers. It
holds no credential and reaches no real target.**

Three rules keep this page honest:

- **Stopped** means that a test shows it, and links to that test.
- Everything else says **not yet**, with the [phase](roadmap.md#phases) that brings it,
  or **never**, with the reason.
- What a model does or refuses never counts as protection.

## What is protected

1. **Credentials:** no agent ever holds one.
2. **Targets:** nothing happens there that the operator didn't grant.
3. **The operator's decision:** nobody else opens a session, widens a warrant or
   undoes a lock.
4. **The record:** afterwards the operator can see what was done and what was refused.
   Not yet: today it is kept in memory and nobody can read it. Phase 2.

## Who attacks

| Who | What they hold |
| --- | --- |
| **Misled agent** | the tools, and the best intentions; something it read told it what to do |
| **Hostile client** | the pipe to our server: any bytes, at any pace |
| **Neighbour** | another program under the operator's account, an agent with a shell included |
| **Lying target** | the answer of a server that was taken over |
| **Tampered supply** | a package, an action or a compiler that isn't what was reviewed |
| **Hurried operator** | every right, and little time to read |

**Trusted, and what follows if that is wrong:** the operator, an administrator of the
machine, Node and the operating system. Whoever controls one of these controls
TaskWarrant.

## Attacks

### By a misled agent or a hostile client

| Attack | Today | What is left |
| --- | --- | --- |
| Use an operation, target or argument that wasn't granted | **Stopped:** everything that no single warrant covers is [denied](../tests/unit/core/policy/decide.test.ts), and it [never reaches a target](../tests/unit/service/sessions.test.ts) | A warrant that is too wide is still a warrant |
| Unlock, approve, widen a warrant or lengthen a session | **Stopped:** [no tool](../tests/unit/mcp/tools.test.ts) does it, and the client's object [has no way there](../tests/unit/service/sessions.test.ts) | |
| Lengthen a session by setting the computer's clock back | **Stopped:** [time that passes counts](../tests/unit/service/sessions.test.ts), whatever the clock says | Who may set the clock is an administrator anyway |
| Claim to be somebody else | **Stopped:** a name counts only [with its key](../tests/unit/local/pipe.test.ts), the name a client gives in MCP is [never read](../tests/fixtures/v1/mcp.json), and another client's plans and jobs [look like ones that don't exist](../tests/integration/service.process.test.ts) | Who can read the other's key file is the other: see [below](#by-a-neighbour-under-the-same-account) |
| Go on after its key was removed | **Stopped** at [its next call](../tests/unit/daemon/daemon.test.ts), and a session kept from before [doesn't help](../tests/unit/local/pipe.test.ts) | Its jobs run to their own end, unless the operator locks |
| Reach the operator's side over the pipe | **Stopped:** an agent's connection has [five calls and no other](../tests/unit/link/service-end.test.ts); the operator's has two, and neither gives anything away | |
| Disturb other agents or keep a lock out | **Stopped:** [a flood](../tests/unit/daemon/daemon.test.ts) meets a limit per name, [silent connections](../tests/unit/local/pipe.test.ts) push out only each other, a lock [has no limit](../tests/unit/link/service-end.test.ts), and there is a limit on [connections](../tests/unit/daemon/visitors.test.ts) | A flood costs processor time, and a lock can take seconds to get through |
| Make an agent believe that a job didn't start | **Stopped:** a lost answer is [`unknown`](../tests/unit/link/agent.test.ts) | After a restart the agent can't find out, but the operator can: `twarrant audit <plan>` [knows it](../tests/integration/audit.contract.test.ts) |
| Find out what exists by trying | **Stopped:** a refusal [doesn't say why](../tests/unit/core/policy/decide.test.ts) | An agent sees everything it was granted; how long an answer takes was not measured |
| Get a second run out of one plan | **Stopped:** it [starts once](../tests/unit/service/jobs.test.ts) and a permit [works once](../tests/unit/broker/broker.test.ts) | An agent can always plan again. Limits on how often come with operations that change something, phase 5 |
| Do harm with what is allowed | **Never** fully: whoever may restart a service can do it at the worst moment | Narrow warrants, short ends, and approval for scripts in phase 5 |
| Confuse the parser: duplicate keys, broken Unicode, deep nesting, huge numbers | **Stopped:** [refused](../tests/unit/kit/json/parse.test.ts), and [answered without repeating it](../tests/fixtures/v1/mcp.json) | |
| Fill the memory with one endless line or thousands of requests | **Stopped:** [a fixed buffer](../tests/unit/wire/lines.test.ts), [a pace and a limit on calls](../tests/unit/cli/mcp.test.ts), and at most 100 plans and jobs [per client](../tests/unit/service/jobs.test.ts) | Requests that aren't tool calls have no pace. They only cost processor time |
| Stop reading, so that writing blocks and no time limit or lock works | **Stopped:** [it ends by itself](../tests/integration/mcp.process.test.ts) | |
| Vanish and leave a job running | On purpose: [it goes on](../tests/integration/service.process.test.ts) to its own time limit, and a lock ends it. In a demo of its own [the session locks](../tests/integration/mcp.process.test.ts) | If the service is killed, no cleanup happens. The made-up jobs end with it; real ones won't. Not yet: phase 3 |
| Flood the audit log until the interesting entries are gone | **Stopped:** each agent has [a share of its own](../tests/unit/audit/writer.test.ts), nothing younger than 90 days makes room, and refusals are counted | It can hide what it was refused behind [100 made-up names](../tests/unit/audit/limits.test.ts) an hour, not that it was refused. An agent that fills its share stops itself |
| Run a job that isn't in the log | **Stopped:** it is [on the disk first](../tests/unit/daemon/log.test.ts), or it doesn't start | What the job does on the target is only as visible as its name |

### By a neighbour under the same account

| Attack | Today | What is left |
| --- | --- | --- |
| Read a key in the data folder, and be that agent or lock | **Not stopped.** Other accounts [can't read it](../tests/unit/local/folder.test.ts): Linux checks that; on Windows it depends on the folder, and the usual one is closed | **Never** in the simple mode. A key keeps agents apart by mistake, not by force. The protected mode of phase 4 ends it for the service's own files |
| Make itself a key with `twarrant clients add` | **Not stopped,** and in the demo there is nothing to gain | Not yet: a key alone gives nothing once warrants are chosen at the unlock, plan 3 of phase 2 |
| Read, change or delete the audit log | **Not stopped.** A changed file is [noticed only if it makes no sense](../tests/unit/audit/file.test.ts) | **Never** in the simple mode. It tells an agent with a shell which targets exist and why it was refused. The protected mode of phase 4 takes the file out of its reach |
| Hold the audit log so that nothing can be written | No job starts, a lock [works at once](../tests/unit/daemon/log.test.ts), and the gap is recorded | **Never** in the simple mode |
| Take the place of the service and wait for agents | **Stopped** for whoever doesn't have the key: [nothing is sent](../tests/unit/local/pipe.test.ts) before the service has proven itself, a certificate counts for nothing, also when another account does it | The name can be taken, and then the service says that it can't start |
| Stop or suspend the service | **Not stopped.** Agents then [get no answer](../tests/unit/link/agent.test.ts), and nothing new starts | **Never** in the simple mode |
| Change our files, or read our memory | **Not stopped** | **Never** in the [simple mode](design.md#local-vault): programs of one account aren't separated. The protected mode of phase 4 keeps the service and the vault out of reach |
| Go around TaskWarrant with credentials lying elsewhere, such as an SSH key in the home folder | **Not stopped** | **Never:** we can only guard what is given to us. Take such keys away from the agent's machine |
| Read tokens that a client leaves in our environment (Claude Code 2.1.358 does) | We [never pass them on](../tests/integration/mcp.process.test.ts), but they are in our process | Whoever can read our environment can read the client's too |

### By a target

| Attack | Today | What is left |
| --- | --- | --- |
| Send an answer that isn't one | **Stopped:** only a result that [fits the contract](../tests/unit/core/operations/disk-usage.test.ts) is passed on | |
| Hide a credential in an error | **Stopped:** the text of an error [is dropped](../tests/unit/broker/broker.test.ts), and so is [our own](../tests/integration/mcp.process.test.ts) | Two words, such as `target_failed`, are all an agent learns |
| Put orders for the agent into a result | A disk report has only numbers, the mount we asked for and a time | Not yet: logs and database rows can carry any text, from phase 4 on. It can be marked and limited, but an agent may still obey it. That is why the warrant has to hold, and not the agent |
| Never answer | **Stopped:** [a time limit](../tests/unit/service/jobs.test.ts), and a lock [doesn't wait](../tests/unit/service/sessions.test.ts). A target that ignores being stopped [keeps its place](../tests/unit/service/sessions.test.ts) among the four running jobs of its client, also in later sessions | `twarrant status` shows how many never confirmed; `twarrant audit --unconfirmed` [which ones](../tests/integration/audit.contract.test.ts) |

### On the way to the user

| Attack | Today | What is left |
| --- | --- | --- |
| A bad package | **Stopped** at the door: [no runtime package](../tests/guards/toolchain.test.ts), three reviewed ones for development, pinned by hash, without install scripts | A reviewed version could still be bad. Building runs the compiler |
| A bad action, or a secret taken from the checks on GitHub | **Stopped:** [pinned, reading only, without a secret](../tests/guards/workflows.test.ts), and only `npm ci` and `npm run check` may run | GitHub itself is trusted |
| A dangerous import slipped into a change | [Each folder](../tests/guards/layering.test.ts) reaches only what it is listed for, and only three files [use the process](../tests/guards/ambient-authority.test.ts) | Guards catch mistakes, not somebody who sets out to get around them |
| A fake `taskwarrant` package | Nothing is published | Not yet: phase 6 |

### On the operator

| Attack | Today | What is left |
| --- | --- | --- |
| Text that changes what the terminal shows | **Stopped:** [control characters are shown, not sent](../tests/fixtures/v1/cli.json) | |
| A trick to unlock or approve | There is nothing to unlock yet | Not yet: sign-in in phase 2, approvals in phase 5 |
| Steal a session or a passkey | There is none | Not yet: phase 2 |

## Inside one process

The agent's side, with the tools and the protocol, is a process of its own. Service and
broker still share one. The border between those two stops our own mistakes; it is **no protection against hostile code** in that process.
A [permit](design.md#how-a-request-is-decided), for example, can't be forged from
outside, but could be by code beside it. No untrusted code runs there: scripts come with
phase 3, in isolation of their own.

## Keeping this up to date

A plan that adds a way in, a tool, an adapter or a channel adds its rows here. An audit
starts from this page and tries to prove it wrong.
