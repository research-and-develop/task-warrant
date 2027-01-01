---
type: plan
title: Many servers
status: complete
created: 2027-01-01
updated: 2027-01-01
scope: [jobs, servers, mcp, operator, scripts]
related: [roadmap, design, threat-model, plan-20261231-study-and-secure-a-server]
---

# Plan: Many servers

**Goal:** an agent looks at all your servers with one call and gets one answer that it can read, with 5 servers and with 100. At the
unlock you can choose which servers it reaches.
**Roadmap:** phase 4, plan 3

## Starting point

- **Three calls for each server:** [plan, run and status](../../../contracts/v1/jobs.md#calls). With 100 servers that is 300.
- **The 17th job is `busy`** ([limits](../../../src/service/limits.ts)). The agent has to try again until there is room.
- **Results get lost:** the last 100 jobs of an agent are kept. After a second look at 100 servers the first is gone.
- **The list of scripts names every server again for each script** ([`offered.ts`](../../../src/service/offered.ts)).
- **An unlock opens all servers,** always ([`environment/index.ts`](../../../src/environment/index.ts)). A permission can already hold names
  ([`warrant.ts`](../../../src/core/policy/warrant.ts)), but nothing sets them.

Measured on 2027-01-01 with made-up servers, and mostly the sentences that `check-server` really prints:

| One answer about 100 servers | Size |
| --- | ---: |
| Everything, server after server | 79 KiB |
| Servers with exactly the same output put together | 79 KiB: **no two are the same** |
| Lines put together: each line once, with the servers that printed it | 19 KiB, but advice is torn from its problem |
| The same, and what is indented stays with the line above | 29 KiB |
| The same, with only the problems and without advice | **16 KiB** |

An agent gets at most [24 KiB of output](../../../contracts/v1/scripts.md#how-it-ends) today. So both are needed: lines put together, and a short form of `check-server`.

| List of 25 scripts | Today | Names once |
| --- | ---: | ---: |
| 6 servers | 8 KiB | 6 KiB |
| 100 servers | 52 KiB | 8 KiB |

**Not tried:** whether the models of Claude Code and Codex read such an answer correctly. Task 1 finds out before the rest is built.

## Decisions

Confirmed by the owner on 2027-01-01, the last two after the measurement:

1. **Made for 100 servers,** although it begins with 5 or 6. The limit stays at 200.
2. **One call for several servers only for scripts that read.** One that changes something takes one server at a time, so a mistake hits one.
3. **One short answer,** and the full text of a server when the agent asks for it. `check-server` gets a form with only `PROBLEM` and `NOT SEEN`.
4. **`twarrant unlock --on web-01,'db-*'`** opens exactly the servers it shows, not one that is added later. Without `--on`, all are open as today.
5. **Equal lines are put together, not equal results.** The owner was told "12 servers: the same". The measurement shows that this never happens.
6. **No new tool.** The five take several servers too, so an agent has nothing more to learn.

## How it works

### For an agent

| Call | New |
| --- | --- |
| `scripts` | the answer has `servers`, all that are open. `targets` of a script is `"all"` if it can run on all of these, otherwise the names as today |
| `plan` | `targets` instead of `target`: up to 200 names, or `"all"`, which means those that the list shows for this script at that moment |
| `run` | answers with a `group_id` and the number of servers |
| `status` | `group_id`: waits like today, then the answer below. With `target` beside it: the whole result of that one server |
| `cancel` | `group_id`: stops what runs, and nothing more begins |

An answer, once all have ended:

```json
{
  "status": "ended", "group_id": "…", "script": "check-server", "version": "…", "servers": 40,
  "results": [
    { "on": { "all_but": ["web-07"] }, "status": "succeeded", "exit_code": 0 },
    { "on": ["web-07"], "status": "failed", "code": "exit_code", "exit_code": 255 }
  ],
  "output": [
    { "on": "all", "text": "PROBLEM   Updates are not installed by themselves" },
    { "on": ["db-01", "db-02"], "text": "PROBLEM   Open to the network, and seldom meant for everybody: 5432(postgres)" }
  ],
  "errors": [{ "on": ["web-07"], "text": "ssh: connect to host … port 22: Connection timed out" }],
  "shortened": false
}
```

- While it runs, it only says how many have ended, run and wait.
- **Each server is a job of its own,** with its own decision, its own minutes and its own entry in the log.
- **They take turns:** the groups of one agent use 12 of its 16 places, so it can do something else meanwhile. The next begins when one is back.
- **A server where nothing began is `skipped`,** with the reason: cancelled, denied by now, another version trusted by now, or no room in the log.
- **One that fails doesn't stop the others.**
- **Too long?** Output and errors together get 32 KiB, as for one job, the names included. What many have said comes first. The rest is shared out evenly, so one server
  that prints a lot takes nothing from the others. `shortened` says that there is more.
- The last five groups of an agent stay readable.

### For the operator

- `--on` takes names, and `*` for any characters. The offer shows **every** server that opens, and how many stay closed.
- A name or pattern that fits no server: exit code 1, and nothing opens.
- `status`, `lock` and the offer count waiting servers too.

## Security

| Somebody could | So |
| --- | --- |
| Reach a closed server through `"all"` or a long list | each server is decided by [`decide.ts`](../../../src/core/policy/decide.ts), at the plan and again when its turn comes |
| Let a script that changes something run on many | refused after the permission is checked, so that it tells nobody what they may not know. A new version of a script never joins a group that has begun |
| Go on after a lock, `untrust` or `servers remove` | what waits is dropped before what runs is stopped |
| Find out which servers exist | `denied` names those of the given names that aren't open. One plan for each says the same today |
| Speak for another server | who said something comes from us, never from the text |
| Push the others out with a long output | the even shares above |
| Hold up a lock: 200 servers with 32 KiB of very short lines each | only the first 500 lines of each are compared, once, at the end. To be measured |
| Make an answer too large with names instead of text | names count as well, and `all_but` keeps them short |
| Fill the memory | five groups of 200 at most |
| Take all places | 12 for groups, 16 for each agent, 32 in all, as before |
| Get in through a pattern | patterns are only for the operator, and become names before the offer is shown |

## Tasks

- [x] **1. Put lines together,** and show such an answer to real models before anything else is built
  - Files: new `src/core/jobs/together.ts`, its unit test
  - Proof: nothing is lost or given to the wrong server, with random outputs; the largest answer fits into one message; the worst case is measured. Claude Code and Codex answer ten
    questions about 100 made-up servers, such as "which ones have an open database?". If they fail, the form changes first
- [x] **2. Groups in the service:** taking turns, a lock in the middle, skipped servers
  - Files: new `src/service/group.ts`, `client.ts`, `sessions.ts`, `work-session.ts`, `client-work.ts`, `limits.ts`, `src/core/policy/`
  - Proof: each row of the table above; 200 servers; two agents at once; the clock and the log
- [x] **3. The five calls,** on the way to the agent
  - Files: `contracts/v1/jobs.md`, `mcp.md`, `tests/fixtures/v1/`, `src/core/jobs/client-side.ts`, `src/link/agent-answers.ts`, `src/mcp/tools.ts`, `src/service/offered.ts`, `src/demo/`
  - Proof: the cases of the contract, also through both versions of MCP; one server works as before
- [x] **4. `unlock --on`**
  - Files: `src/cli/commands/unlock.ts`, `src/daemon/offer.ts`, `src/environment/index.ts`, `src/core/operator/desk.ts`, `contracts/v1/service.md`, `cli.md`
  - Proof: a server added later stays closed; 200 names on the screen; a pattern that fits nothing; together with `--only` and `--read-only`
- [x] **5. `check-server` with `show`:** `all` or `problems`, and both guides for agents
  - Files: `library/check-server.sh`, `library/server/check-server.sh`, `src/cli/guide-servers.ts`, `guide.ts`
  - Proof: on all eight systems; no problem is missing in the short form
- [x] **6. Ubuntu 26.04,** beside the eight systems of `npm run library`
  - Files: `scripts/lib/test-servers.ts`, `docs/development.md`
  - Proof: all four scripts and `servers add --new-user`
- [x] **7. The two virtual machines of the owner,** with a TaskWarrant of their own for the test. Also what plan 2 couldn't try: a real restart, a firewall, real Docker
  - Proof: both in one call; one of them switched off; `secure-logins` and `automatic-updates`, a restart after them, and the login still works. Their addresses never get into this repository
- [x] **8. 100 servers at once:** 100 names for a few containers, and real clients that look at all of them
  - Proof: how long it takes, how much memory, how long a lock takes in the middle
- [x] **9. An independent review** of groups and `--on` that tries things
- [x] **Docs:** contracts, design, threat model, README
- [x] **Roadmap review**

## Not in this plan

- **Adding many servers at once.** Each still needs its block pasted once. With 6 that is fine, with 100 it isn't, so it needs a plan of its own
- Labels such as "production" for servers: once patterns are not enough
- Other servers for each agent in one unlock: an unlock is the same for all agents that it names
- Changing many servers in one call (decision 2)

## Changes while building

All on 2027-01-01:

- **The form held:** Claude Code and Codex answered 10 of 10 questions about 100 made-up servers, each twice, before anything else was built. The worst output takes 0.2 s to put together.
- **A group has the id of its plan.** Whoever lost the answer of `run` can ask for it, and `twarrant audit <plan>` finds all its jobs.
- **`denied` for several servers is one entry in the log,** not one for each: otherwise one call could write 200.
- **The input of a tool is described as one object** with fields that may be left out. Some clients refuse a tool whose input is a choice.
- **The short form says `No problem was found`** when there is none. An empty output would look like a failure.
- **Ubuntu 26.04 has other small programs and another `sudo`,** both written in Rust. None of the four scripts needed a change there. `automatic-updates` takes about a minute for its dry run.
- **100 names on nine containers,** two of them switched off: `check-server` on all of them takes 50 s with 12 at once, and the answer has 3 KiB, or 7 KiB in the long form. Containers of one system are alike, so real servers
  say more. A lock in the middle takes 0.1 s. Claude Code and Codex both needed one plan, and named the two silent servers and all twelve open databases correctly.
- **The independent review** found no way to a closed server, and nothing that starts after a lock. It found five faults, all fixed with a case: with very many servers the room for errors stayed empty, because no whole line fitted into an
  even share; a group began where an older version of the script was still changing something; places of a group that doesn't stop were given away twice; with `--on`, a new server under the name of a removed one was open; and exactly
  500 lines counted as too many. It also showed that the groups of three agents could keep a fourth one out for ever, so groups leave 4 of the 32 places free.
- **The two virtual machines,** Ubuntu Server 24.04 and 26.04 on Hyper-V, from the images that Ubuntu publishes: the block of `--new-user` pasted twice, and both checked in one call in 2 s. `secure-logins` was proved from outside:
  a password was refused, a key let in, also after a restart with a new kernel. Undo brought passwords back, and a lock in the middle of the change left everything as it was. `automatic-updates` leaves Ubuntu alone, where updates
  are on from the start. Switched off by hand, it switched them on, and undo gave back the same files to the byte; the daily turn of the system installed 67 updates. Behind `ufw` and behind `nftables`, a port of real Docker was reachable
  from outside, as `check-server` warns. With one machine off, the answer took 15 s and named it.
- **Two things only a real server showed:** seconds after a start, `check-server` called the clock wrong, although its service was still looking for a time server. Now that is `NOT SEEN` for ten minutes. And `visudo` of 26.04 talks when
  it was told to be quiet, so the block for a new user hides that.

**Not tried:** the rules of SELinux on a real server, and a firewall of a provider.

## Review notes

- **Round 1, authority and races:** a new version of a script during a group, and a lock between two turns, were open. Both are in the table now.
- **Round 2, hostile input and failure:** short lines that hold up a lock, names that make an answer too large, and one server that pushes out the others were found. `results` was added, because a server that is
  switched off says nothing.
- **Round 3, unproven claims and scope:** putting equal results together was dropped after the measurement. The short form stays: without it 100 servers don't fit. Whether models read the answer is
  not proven, so it is task 1.
- **Verdict:** ready. The owner agreed to decisions 5 and 6 on 2027-01-01.
