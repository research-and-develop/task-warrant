---
type: plan
title: Notices
status: complete
created: 2026-12-30
updated: 2026-12-30
scope: [notices, audit, cli, security]
related: [roadmap, design, threat-model, plan-20261229-audit-log, plan-20261229-sign-in-page]
---

# Plan: Notices

**Goal:** you hear of what you should look at, such as a wrong code with the right password, without
reading the audit log. A window can stay open for it, and Telegram can later use the same way.
**Roadmap:** phase 2, plan 5, the last of the phase

## Starting point

The audit log has almost everything worth telling (`src/audit/`), but somebody has to look.
Only wrong attempts are told, after the next sign-in (`src/cli/signing-in.ts`). The window of
`twarrantd` stays silent on purpose: a terminal that takes no text, for example while
something in it is marked, would hold up the service, the lock included (`src/daemon/serve.ts`).

## What was tried

On 2026-12-30, with Node 26.15.1 on Windows, and a log with 8,000 jobs that was written to all the time:

| Programs that look | Entries written | Lost | Usual write | Slowest write |
| --- | ---: | ---: | ---: | ---: |
| none | 7,660 | 0 | 0.4 ms | 2.5 ms |
| one, every 2 seconds | 12,980 | 0 | 0.4 ms | 6.2 ms |
| three, every 20 ms | 8,940 | 0 | 0.4 ms | 5.8 ms |

One look usually took 4 to 7 ms, at most 13, and the side file of the log didn't grow. **Not tried:** Linux, a log with a
million jobs, and the bell in different terminals. Task 1 does that first.

**Task 1,** the same day, with a log of a million jobs:

| One look, usual time | Windows | Linux, Node 24 |
| --- | ---: | ---: |
| nothing new | 2.4 ms | 1.2 ms |
| 5,000 new refusals | 9 ms | 7 ms |
| from the beginning, with a million refusals instead | 2 s | not tried |

The bell reaches a terminal on Linux. `winpty`, which an old Git Bash needs, swallows it. In Windows Terminal the owner saw
the notice of a wrong code; the sound of the computer was off, so the bell itself is still to be heard.

## Decisions

Confirmed by the owner on 2026-12-30:

1. **Notices are read from the audit log, by a program of their own.** The service does nothing new and
   can't be held up by them. None is lost when nobody looks: it is still in the log.
2. **`twarrant notices` shows the newest and ends; `--follow` stays open** and tells new ones within
   about two seconds. The important ones ring the bell of the terminal.
3. **What an agent can cause is summed up:** refusals come as one notice per agent, then at most
   every ten minutes with the new number. Otherwise an agent could bury what matters. A failed job is
   no notice: its agent knows, and it is daily business.
4. **`twarrant unlock` says when the last unlock was, with which factor, and how many notices came since.**
   An unlock that wasn't yours is seen there, also if no window was open.
5. **Telegram comes after the vault of phase 4,** because its token is a secret that needs a place. This plan
   makes the port that it plugs into. Until then `--follow --json` lets a script of yours pass
   notices on.

## What you see

```
$ twarrant notices --follow
2026-12-30 09:12:40    opened for claude until 17:12, signed in with a passkey
2026-12-30 09:40:02    codex was refused 14 times: target not covered
2026-12-30 10:03:17 !  wrong code WITH THE RIGHT PASSWORD. If that was not you: twarrant password
2026-12-30 17:12:40    the session ended, agents wait
Waiting for new ones. Ctrl+C stops it.
```

| Notice | Important | From |
| --- | --- | --- |
| wrong code or passkey with the right password | yes | `sign_in_failed` |
| the sign-in was changed: password, second factor, a passkey more or less | yes | `sign_in_changed` |
| the service was killed | yes | a start without a stop before it |
| entries were lost, or an agent's share of the log is full | yes | `entries_lost`, `log_full` |
| a job ended a minute ago, and its target hasn't confirmed that it stopped | yes | the job |
| the log is gone, damaged, or another one than before | yes | the look itself |
| opened, for whom, until when, with which factor | no | `session_opened` |
| locked, or ended by itself | no | `session_closed` |
| wrong password; refusals of one agent | no | counted |

`--last <n>`, `--json` and `--data <folder>` work as with `twarrant audit`. A notice never has a
link, or people learn to click on one. It names a command.

## Shape

```
service ── writes ──> audit log <── looks ── src/notices ── tells ──> channel: the terminal
```

- **`src/audit/`** gets one more question: everything after a running number, at most so much. Counted
  rows get a new number when they grow, so they come again.
- **`src/notices/`** may import `src/audit`, `src/core` and `src/kit`. `what.ts` is pure: lines of the
  log in, notices out. `follow.ts` looks, remembers how far it was, and hands them to a channel one
  after the other. While a channel is slow, it doesn't look: what comes meanwhile is
  summed up at the next look.
- **The port** is one function, `tell(notice)`. A notice is data with a word for its kind, not text: a
  channel to the outside can leave out names of agents and targets, as agreed for
  [Telegram](../../design.md#telegram).
- **The first adapter** is in `src/cli/`. The bell is a new, fixed call beside `out` and `err`,
  because `CliIo` escapes every control character.

How far a window was is not remembered on the disk. `unlock` counts from the last
`session_opened`.

## Security

| Attack | Answer |
| --- | --- |
| An agent causes thousands of refusals, under one name or many | one notice per agent and ten minutes; more than 20 agents become one line |
| It puts control characters or a false line into a name | names are checked before they reach the log, and everything is escaped again when it is shown |
| Somebody rings the bell all the time | at most once a minute |
| A notice gets lost, or the window hangs | nothing depends on it: no decision, no lock, and it stays in the log |
| A program looks all the time, to block the log | tried: no entry was lost. A program that locks the file on purpose can do so today, and that is counted |
| A program of the same account changes or replaces the log | **not stopped** in the simple mode, as today. A log that goes backwards or is another one is told |
| An agent reads the notices | it can read the log already; notices say nothing more |

## Tasks

- [x] **1. Risks first:** a look at a log with a million jobs, on Linux too; the bell in Windows Terminal,
  Git Bash and WSL
  - Proof: a table here. If a look takes longer than 50 ms, it needs an index or a smaller question
- [x] **2. The question to the log:** everything after a number, and jobs that ended without a confirmation
  - Files: `src/audit/reader.ts`, `tests/unit/audit/`
  - Proof: tests with a log of versions 1, 2 and 3, a counted row that grows, and a log that is replaced
- [x] **3. What is a notice:** `src/notices/what.ts`
  - Proof: a test per row of the table above, and floods from one agent and from 1,000
- [x] **4. Following:** `src/notices/follow.ts` with the port
  - Proof: tests with a slow and a failing channel, a log that comes later, goes away and comes
    back, a clock that is set back, and Ctrl+C
- [x] **5. The commands:** `twarrant notices`, and the line in `twarrant unlock`
  - Files: `src/cli/commands/notices.ts`, `src/cli/commands/unlock.ts`, `contracts/v1/cli.md`, `tests/fixtures/v1/cli.json`
  - Proof: `tests/integration/notices.contract.test.ts` with a real service: a wrong code is told while
    the window is open; a window that takes no text doesn't hold up a lock
- [x] **6. Try to break it:** change each check and see a test fail; a review by somebody who didn't write it
- [x] **Docs:** contract, design, threat model, `README.md`, `AGENTS.md`
- [x] **Roadmap review:** and the audit that ends phase 2

## Not in this plan

- **Telegram, e-mail and pop-ups of the system:** a pop-up on Windows needs another program to be started,
  and only the browser may be. Each is one more channel later.
- **A secret that ends soon:** phase 4, with the first secrets.
- **A new agent key:** without an unlock it gives nothing, and `unlock` shows it.
- **A warning before a share of the log is full:** that takes more than 11,000 jobs a day for 90 days.
- **Lock and requests for an unlock through a channel:** with the first channel that can answer.

## Changes while building

- **One waiting time for all,** ten minutes: with one minute for what is important, an agent with a full share of the
  log could have rung the bell every minute.
- **A list goes back seven days,** `--since` further. It has one line for each agent or reason, and what is important is
  never cut for something that isn't. `unlock` names the day to begin with.
- **A folder in disorder** is told like a log that can't be read.
- **`--follow` ends when nobody reads it any more,** or it would run on unseen behind `| head`.
- **`--json` is plain ASCII now,** here and in `twarrant audit`: what a changed log holds could have broken it.

## Review notes

- **Round 1, authority and hostile input:** the first idea was a call to the service. Dropped: it would
  give the service more to do for something that must never hold it up. Refusals were to be
  told one by one; an agent decides how many there are.
- **Round 2, failure and races:** the end of a job doesn't get a new running number, so jobs without a
  confirmation have a question of their own. A log that was moved away starts again at one: a
  window that waits for higher numbers would stay silent for good.
- **Round 3, scope:** left out remembering what was seen, a warning about shares, and notices
  about failed jobs.
- **Round 4, over the finished code, by a reviewer who had not written it:** eight findings, all fixed. The main ones:
  `unlock` counted an important notice that `twarrant notices` then didn't show; many refusals of one
  agent hid what was important about another; a changed log could stop an unlock; a job was told as
  unconfirmed after it had been confirmed.
- **Tried to break:** 69 checks removed one at a time. What no test noticed got one, was dead, or makes no
  difference.
- **Verdict:** ready; the owner confirmed the five decisions on 2026-12-30.
