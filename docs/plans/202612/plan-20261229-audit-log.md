---
type: plan
title: The audit log
status: complete
created: 2026-12-29
updated: 2026-12-29
scope: [audit, service, cli, security]
related: [roadmap, design, threat-model, plan-20261228-separate-service]
---

# Plan: The audit log

**Goal:** what agents did, and what they were refused, is still there after a restart, a
crash and a flood. `twarrant audit` shows it, also what became of a job whose answer got
lost, and which jobs never confirmed that they stopped.
**Roadmap:** phase 2, plan 2

## Starting point

The service already records through a port, `Journal` in `src/service/ports.ts`: it has
kept an entry when it returns, or it throws. A job that can't be recorded doesn't start,
and ending or locking never waits for a record. The only adapter, `MemoryJournal`, keeps
1,000 entries in memory, so a restart or 1,000 refusals wipe it. Nobody can read it.

Tried on 2026-12-29 with Node 26.15.1 on Windows and, except for the last three rows, 24.16.0 in WSL:

| Question | Result |
| --- | --- |
| A write that is on the disk when it returns | about 0.5 ms on both, 5 ms at worst |
| A write that a power cut may undo, but no crash of ours | 0.01 to 0.03 ms, 8 ms at worst |
| Writer killed in the middle, five times | no row was lost that it had confirmed, and the file opens at once |
| Another program holds the lock for writing | our write fails at once, and works again when that program is gone |
| Disk full (simulated) | the write fails; works again when there is room |
| Something else in the file, or half of it missing | noticed; the check takes 0.4 s with a million jobs |
| Reading while the service writes, and after it was killed | works |
| **A reader that stays open** | **the side file (`-wal`) grows, 85 to 100 MB after 5,000 writes.** With a size limit it shrinks to that once the reader is gone |
| **Killed, then only `audit.db` renamed** | **the entries are lost:** they were still in the side file, and a new log at the old place deletes it |
| A million jobs | 258 MB; the last 50 in 0.2 ms, removing one and adding one 0.5 ms, at worst 22 ms |
| One agent refused as widely as possible for 90 days, with the limits below | 16 MB |

## Decisions

Confirmed earlier: a job that can't be recorded doesn't start; a lock never waits for the
record; the log can't be exchanged for another by a module; no arguments and no results.

Confirmed on 2026-12-29:

1. **`twarrant audit` needs no sign-in.** The log is a file of your account, so in the
   simple mode a password in front of it would only look like protection. The price: an
   agent with a shell can read which targets exist and why something was refused. In the
   protected mode of phase 4 the file is out of its reach.
2. **At least 90 days are kept,** and older entries as long as there is room: one million
   jobs per agent, about 260 MB. Each agent has a share of its own, so none can push out
   what another did. **An agent that fills its share within 90 days starts no more jobs**
   until you begin a new log: otherwise it could bury one job under a million others. One
   job every eight seconds, day and night, is just within it. At full speed an agent gets
   there in about two days.
3. **Refusals are counted, not listed one by one:** per hour, what was asked, why it was
   refused and how often. After 100 different ones in an hour, new ones of that agent
   are one number. So an agent can hide *what* it tried, but not *that* it tried so much.
4. **A log that can't be read stops the start.** `twarrantd` says so and leaves it alone.
   Beginning a new one by itself would hide that something is gone. You begin a new one,
   also when a share is full, by moving the folder `audit` into another folder while the
   service is stopped; `twarrant audit --data <that folder>` still reads it there.
5. **No seal against changes for now.** Whoever runs under your account can change the
   file, and could make any seal anew. Only the protected mode helps, or a copy
   elsewhere. The documents say so plainly.

## Shape

```
service ── Journal (port) ── src/audit: writer ──┐
                                                 ├── <folder>/audit/log.db
you ───── twarrant audit ─── src/audit: reader ──┘    read only
```

| Folder | May import | Built-ins | Holds |
| --- | --- | --- | --- |
| `src/core/journal/` | as `src/core` | none | the types of the entries, moved from `src/service/ports.ts`, so that both sides can use them |
| `src/audit/` | `src/core`, `src/kit` | `node:sqlite` | the writer, which is the second adapter of `Journal`, and the reader. Gets a path, knows no folder |

`src/daemon` and `src/cli` may import `src/audit`. `src/demo`, `src/mcp` and `src/link` may
not: an agent's way never leads to the log. `twarrant mcp --environment demo` keeps its
journal in memory.

**The command reads the file itself** and doesn't ask the service. It works while nothing
runs, which is when somebody wants to know what happened, and a long question can't hold
up a lock. It reads everything it needs, closes the file, and only then prints: `| less`
would otherwise keep it open.

## What is kept

Three tables, and a number for the version of the file. Any other version than ours stops
the start. Tables and version are made in one transaction.

| Table | One row for | Fields |
| --- | --- | --- |
| `jobs` | each job | job, plan, client, environment, operation, target, warrant, started, ended, status, problem, returned |
| `refusals` | each client, hour, call, reason, operation and target | how often, first and last time |
| `events` | service started or stopped, session opened or closed; per hour, entries lost | time, what, and its details |

- **`returned`** is when the target gave the job back, or when it was clear that the job
  never got there, as with a lock while it was being recorded. A job without it is
  *unconfirmed*: something may still run. So `job-ended` says whether the job has
  returned, and a new event `job-returned` follows if it does later. It replaces
  `cleanup-unconfirmed`.
- **An end that couldn't be written is kept in memory** and written with the next entry
  that works, at the latest when the service stops. There are never more than jobs.
- **After a crash,** the start marks every job without an end as `no_end_recorded`, before
  anybody can connect. It says what is known: the job may have ended well.
- **The plan's id** is kept with the job. It is what an agent still has after an `unknown`.
- **On the disk before it returns:** jobs and events. Refusals may lose the last moments
  in a power cut, but not when the service is killed.
- **A gap is counted** per hour as "n entries lost", with the next write that works. If the
  service dies before that, only the missing end of a job shows it.
- **A full share is no gap.** The port tells it apart from a failed write; it counts as a
  refusal with the reason `log-full`, and `twarrant status` shows for how many agents.
- **Order** is a running number over all three tables, not the time, because a clock can
  be set back.
- **Age is counted in days on which something was recorded.** A clock that jumps a year
  ahead and back is two days, and removes nothing.
- **Removing** happens in small steps, in the same transaction as the entry that makes it
  necessary: old refusals and events, and a job only when its agent's share is full.

## The command

```
twarrant audit [<id>] [--client <name>] [--unconfirmed] [--since <time>] [--before <time>]
               [--last <n>] [--json] [--data <folder>]
```

- The last 50 lines, the newest at the bottom; `--last` from 1 to 1,000. With `--before`
  everything older can be reached. Times are in UTC.
- `<id>` is a job or a plan. For one that isn't there it exits with 1 and says that no job
  was started from it **so far**, as far back as the log goes. That is final only once the
  plan has expired, or after a lock or a restart: a service that hangs may still read the
  request.
- A job without an end is shown as "no end recorded", never as "running": the file can't
  know. `--unconfirmed` lists every job without `returned`, so also those running now.
- `--client` shows that agent's jobs and refusals, and no events.
- `--json` gives one object per line. `kind` is `job`, `refusal` or `event`; every field and
  each value of `status` and `reason` is in the contract. This format is public, the
  tables are not.
- No log yet: it says so and exits with 0. Damaged, of another version, or busy for more
  than five seconds: exit code 1, and **each has its own message**. Busy is never called
  damaged. The start of the service waits in the same way; only its writes don't.

## Security

- **The attacker controls** the names of operations and targets in refused requests (at
  most 64 and 63 characters, `a`–`z`, `0`–`9`, `.`, `-`, `_`), how often it asks, when it
  goes, and, in the simple mode, the file itself.
- **Must never happen:** a job that runs and isn't in the log; an agent's flood that
  removes or hides what others did, or its own jobs; a secret, an argument, a result or
  the text of an error in the log; a lock that waits for the log; an answer to an agent
  that changes with what the log holds, except `not_recorded`.
- **`not_recorded` tells an agent** that its share is full or the disk is. That is little,
  and it needs to know that nothing ran.
- **The file is not trusted when it is read.** Each row is checked against a schema, and
  text goes through `CliIo`.
- **All shares together have no limit.** Only the operator gives names, and a full disk
  stops every job, which is the safe side.
- **What stays open:** a disk that hangs instead of failing holds up the service, the lock
  included, because writing is not done in the background. Jobs that were told to stop
  were told before the write. A thread of its own would solve it, and comes when a real
  target makes it worth it: phase 4.

## Tasks

- [x] **1. The writer** (first, because everything depends on it)
  - Files: `src/core/journal/`, `src/audit/`, `src/service/{ports,job,client,recorder}.ts`, guards
  - Do: the tables, shares, counting, the gap, `returned`, ends written later, the plan's
    id; a size limit for the side file. A start stops when it finds a side file without its log
  - Proof: the tests of the port run against both adapters; a process killed while it
    writes, many times, never loses a confirmed job; full disk, file locked by another
    program, damaged, newer and foreign files, and one killed during its first start; the clock a
    year ahead and back, and nothing is removed or out of order; one agent floods for a
    simulated year, also with a full share, and the jobs of another are all still there
- [x] **2. In `twarrantd`**
  - Files: `src/daemon/`, `src/demo/`, `src/local/` for the folder, `src/link/operator-answers.ts`
  - Do: claim the folder, open the log, mark what was interrupted, then listen. At the end
    lock, close the pipe, record the stop, close the log, and only then
    release the folder
  - Proof as processes: killed during a job, started again, and the job has `no_end_recorded`;
    a log that can't be written lets no job start, and `lock` still works
- [x] **3. `twarrant audit`**
  - Files: `src/audit/`, `src/cli/commands/audit.ts`, `contracts/v1/audit.md`, fixtures
  - Do: as above; an option without a value is new for the commands
  - Proof: contract cases, with a log made by the service itself; a lost answer of `run`
    is found by its plan, also after a restart, and a service that was suspended
    and starts the job after the question; reading while the service writes
- [x] **4. Try to break it:** remove each check in turn; random bytes in the file; the
  audit open in a pager during a flood; both real clients, and compare the log with what
  they did
- [x] **Docs:** contract, design, threat model (the flood, the `unknown` job, the reader
  under the same account), `README.md`
- [x] **Roadmap review:** pending plans and phases checked against what was learned

## Not in this plan

- Who signed in and what was unlocked: plan 3 adds these entries
- Notices, for example before a share is full: plan 5
- Which script ran: phase 3 adds its hash to the job
- A backup or a copy on another machine: with the backup of the vault
- Other limits than those above: as soon as somebody needs them

## Changes while building

- **No mark after a crash.** A job without an end already says so. The one word for it,
  `no_end_recorded`, also covers a job that runs now.
- **`service-started` is written when the log is opened,** in the same step as the check that
  it can be written. So a log that can't be written stops the start too.
- **Ends that are owed and the gap** are kept by the service, not by the log: every journal
  gets that for free.
- **Refusals without names don't count** towards the 100, and new names beyond them are
  still counted per call and reason instead of as one number.
- **A full share** is counted from the first job that doesn't start until one does.
- **A day is a change of the date,** in either direction. Counting only later dates would have
  stopped the count for good after one jump ahead.
- **The last entry waits** for a program that holds the file, up to five seconds. Then
  everything is locked already.
- **`npm run clients`** also compares the log with what each client did.

## Review notes

- **Round 1, all angles, with tests on both systems:** a reader that stays open lets the
  side file grow, so the command closes before it prints; reading through the service
  would let a long question hold up a lock; a job that timed out had no entry for its
  target coming back later; an agent with a share but no minimum age could bury its own
  job in a few hours.
- **Round 2, my own, with tests:** the order needs a running number; the side file needs a
  size limit; a job whose end is missing isn't "running".
- **Round 3, a reviewer that had not written the plan:** 11 findings, all taken up. The main
  ones: moving only `audit.db` away loses entries; a full share would have filled the
  log with "entries lost"; an end that couldn't be written was later reported as a crash;
  "no job was started" was said too early; a clock set ahead would have removed the log;
  older entries were kept but out of reach.
- **After building, another reviewer read the code:** 8 findings, all fixed. An end written
  late made a job unconfirmed again; one jump of the clock stopped all removing; a session
  that ended by itself was recorded as locked; `--before` could show the same page again
  and again; a failed start looked like a kill.
- **Each protection removed in turn,** 78 changes: 27 went unnoticed at first, which led to more
  tests. Of the seven left, two change nothing that can be observed, the contract tests catch one,
  and four need a power cut, a network drive, a clock set back within an hour, or a
  write between two reads.
- **Random damage** to 6,030 logs: always a result or a clear message, and the reader
  changed no file.
- **Six readers in a loop** beside a writer for 15 seconds: none of 23,894 writes failed.
- **Claude Code and Codex** through one service: 17 of 17 checks, the log included.
- **Not tried:** a disk that is really full, a power cut, a network drive.
- **Verdict:** ready. The owner confirmed the five decisions on 2026-12-29.
