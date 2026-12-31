---
type: plan
title: Trust a script
status: complete
created: 2026-12-31
updated: 2026-12-31
scope: [scripts, trust, cli, sign-in, security]
related: [roadmap, design, threat-model, plan-20261230-notices]
---

# Plan: Trust a script

**Goal:** an agent writes a script whose first lines say what it needs. You run `twarrant trust`, read it or what
changed in it, and sign in once. From then on the service knows exactly these bytes, and notices every change.
**Roadmap:** phase 3, plan 1

## Starting point

- What was decided: [scripts and server notes](../../design.md#scripts-and-server-notes).
- Nothing about scripts exists yet. An [operation](../../../src/core/operations/operation.ts) has a name and a schema for its
  arguments, and a [warrant](../../../src/core/policy/warrant.ts) names operations, targets and arguments. A trusted script
  fits in there.
- The [file of the sign-in](../../../src/sign-in/sealed-file.ts) can only be written by whoever has the password,
  and is ready for a new version.
- One message over the pipe holds [256 KiB](../../../src/link/format.ts).

**Running a script** is the next plan. Its risks were tried now, on 2026-12-31 with Node 26.15.1 on Windows and
24.16.0 on Linux, because without a stop that works the whole direction would be wrong:

| Tried | Result |
| --- | --- |
| Stop a script that started others in the background, Windows | **they go on**, also after `taskkill /T /F` |
| The same in a job object of Windows, made by the PowerShell that comes with it | all gone, also what a script left behind at its own end. About 0.4 seconds for each run |
| The same on Linux, by the process group | all gone but those that made a session of their own |
| Those too, by a mark in their environment | all gone |
| An environment with only what we put in | works. On Windows without `PATHEXT` PowerShell starts nothing and says nothing |
| Umlauts and special characters in a secret, output and exit code | arrive unchanged |
| A script with Windows line ends, as Git for Windows makes them | runs in Git Bash, fails on Linux |

## What a script says

```sh
#!/usr/bin/env bash
# twarrant: disk-report
# about: Which disks of a server are nearly full
# changes: nothing
# secret: DB_PASSWORD
# arg: limit number 1 100
# arg: kind one-of data logs
# arg: service name
# file: lib/format.sh
```

| Line | Means |
| --- | --- |
| `#!` | `bash`, `sh`, `python3` or `node`. In JavaScript the lines begin with `//` |
| `twarrant` | the name: small letters, digits, `-`, at most 64. The file may be called anything |
| `about` | one line for you and for agents |
| `changes` | `nothing`, or what it changes. Decides which [level](../../design.md#scripts-and-server-notes) can run it |
| `secret` | a variable of the environment that it gets, with the value for the target |
| `arg` | what an agent has to choose: a `number` between two others, `one-of` some words, or a `name` of letters, digits, `.`, `_` and `-`. The script gets it as `ARG_LIMIT` |
| `file` | another file that it uses, in its own folder or below |

The first four are needed, once each. The others come as often as needed. Anything unknown, repeated or malformed is refused, with the number of
the line and what is expected.

## Decisions

Confirmed by the owner on 2026-12-31:

1. **The script describes itself, in its first lines,** and this is the standard for every script. No second file that can get lost or say something else. An
   agent writes them, and `twarrant scripts <folder>` tells it what is wrong, before you are asked.
2. **Arguments are numbers, choices and names, never free text.** Such a value can't be code, an option, a path or an
   address, even where a script is careless with it. If a script needs something else, the choice goes
   into the script, or a new kind comes with the first case that needs it.
3. **First you read, then you sign in, once for all.** `twarrant trust <folder>` shows one script after the other: the
   whole text if it is new, otherwise only what changed, and always first what matters: another secret, or that it now
   changes something. For each you say yes or skip it.
4. **On the page you type the two words,** as for a change of the password. A program that could trust a
   script in your name could do more than one that unlocks. In the terminal it is the password and the code only.
5. **Trusting doesn't lock,** and by itself gives no agent anything: that still takes an unlock. How a new version reaches
   an agent that is at work is decided in plan 3.

*Defaults,* cheap to change:

- A script and its files together have at most 100 KiB and 20 files. Nobody reads more.
- Windows line ends count as normal ones, for the checksum and in our copy. Otherwise each clone on
  Windows would need trust again, and the copy would fail on Linux.
- Only text: no control characters but tab and line end.

## Security

What an attacker controls: every byte in the scripts repository, the names of files, and any program under
your account.

| Attack | Answer |
| --- | --- |
| Change a script after it was read, or while it is being read | read once: the bytes that are shown are the bytes that are sent and kept. What runs later is our copy |
| Change our copy, or add one to the list | the checksum of the list is part of the sealed sign-in, and the list holds the checksum of each script. Making a new one takes the password. A copy that doesn't fit isn't run, and is told |
| Put an old list back, with a script that is no longer trusted | the same checksum. Only together with an old file of the sign-in, which is a [known limit](../../threat-model.md#by-a-neighbour-under-the-same-account) |
| Show something else than what is there: escape sequences, letters that turn the direction, a line pushed out of the window | everything is escaped, as everywhere, and long lines are broken, not cut |
| Compare with a false older version, so that a change looks small | the older one is checked against its checksum, and after the sign-in the service refuses if it isn't the one that counts |
| Use a file from elsewhere: `../`, a link, a drive, a device | only below the folder of the script, without links, and only plain files |
| Two scripts with one name in a folder | both are refused |
| Use a file that it doesn't name | it isn't in the copy, so the script fails when it runs |
| Take a name that means something, such as `PATH`, for a secret | those that we set ourselves are refused. Arguments always begin with `ARG_` |
| Hide something harmful in a long script | **not stopped:** your reading is the protection. An agent can explain it, but the one that wrote it is no judge |
| Ask you again and again until you say yes | only you start `trust`. No tool asks for it |

## Tasks

- [x] **1. What a script says:** read the first lines, strictly
  - Files: `src/core/scripts/`, `contracts/v1/scripts.md`, `tests/fixtures/v1/scripts.json`
  - Proof: fixtures for each line, right and wrong; random bytes never throw; no value that an argument allows means
    anything to Bash, tried in Bash itself
- [x] **2. The checksum and the copy:** each script under its checksum, one list, and its checksum in the seal
  - Files: `src/scripts/`, `src/local/`, `src/sign-in/sealed-file.ts` (version 3, only once something is trusted)
  - Do: first the copies, then the list, then the sign-in. What nothing points to is removed at the start
  - Proof: stopped after each step the old state or the new one counts; a changed copy, list or file of the sign-in
    is noticed; whoever never trusted one can go back to an older TaskWarrant
- [x] **3. What changed:** lines that came and went, with some around them
  - Files: `src/kit/diff/`
  - Proof: random texts: the old one and the changes give the new one; the largest script takes less than a second
- [x] **4. The service's side:** a sign-in for `trust`, take scripts in, take them away
  - Files: `src/core/operator/desk.ts`, `src/link/desk-words.ts`, `src/daemon/desk.ts`, `src/page/browser/page.ts`
  - Proof: nothing without the sign-in for it; a lock in between keeps nothing; the service reads the first lines
    itself and believes nothing that the command says about them
- [x] **5. The commands:** `twarrant trust <file or folder>…`, `twarrant untrust <name>…`, `twarrant scripts [folder] [--json]`
  - Files: `src/cli/commands/`, `contracts/v1/cli.md`
  - Do: `scripts` needs no sign-in. With a folder it says of each whether it is trusted, changed, new or wrong
  - Proof: a real terminal: new, unchanged, changed, skipped, stopped; the same through the page
- [x] **6. Log and notices:** which script was trusted or taken away, with its checksum. It is important, so it rings
  - Files: `src/core/journal/events.ts`, `src/audit/`, `src/notices/`
  - Proof: an older log goes on; a script that can't be recorded isn't trusted
- [x] **Docs:** contract, design, threat model with the table above, README with an example
- [x] **Roadmap review**

## Not in this plan

- **Plan 2, running:** environment, made-up secrets, hiding them in the output, limits, a stop that reaches everything
- **Plan 3, agents:** the levels in a warrant, the five tools, the demo's disk report as a script, a try with
  real clients, and the audit that ends the phase
- Real secrets, SSH and the study of a server: phase 4
- PowerShell scripts, arguments that may be left out, more kinds of arguments: with the first case that needs them
- Asking for trust from a tool, or over Telegram: an agent tells you the command to run

## Changes while building

- **What a script may do stands below its lines, not above them,** because the question comes right after it, and the
  beginning of a long script is out of sight by then.
- **`//` counts only in JavaScript.** To Bash it is the name of a program, and a script would have tried to start it.
- **The copies and the pointer to the list are in our folder, and nothing believes them.** The command needs to find the
  list before anybody signs in. The service compares what it was told with the seal, and puts the pointer right at its start.
- **The log has one entry for all scripts of one sign-in,** so that fifty of them don't push out what else matters.
- **The largest message** was checked against the largest script: 100 KiB stay below 256 KiB also when every
  character has to be escaped.

## Review notes

- **Round 1, all angles, mine:** the list was first a file of its own, which any program could write: now its checksum is
  in the seal. Signing in first gave ten minutes to read everything: now it comes last. A changed script was
  compared with whatever lay in our folder: now with what is sealed. Free text as an argument would have brought
  back code from an agent. Windows line ends would have asked for trust after each clone.
- **Round 2, over the changes:** the command could have sent a description that differs from the script: the service reads it
  itself. Secrets named `PATH` or `ARG_…` could have collided with ours. A name twice in one folder was undecided.
- **Round 3, over the finished code, by a reviewer who had not written it:** no way to trust a script without the sign-in. Ten
  findings, all fixed. In Node a hidden line end turned a comment into code; empty lines could push a harmful one out of
  what a terminal keeps; a script whose copy was deleted looked like the trusted one; some characters could
  not be seen; wide letters could imitate a row; trusting one script after the list was damaged silently dropped the others;
  a hundred thousand spaces held the command up; `changes: nothing, it says` looked like `nothing`; more names
  belong to the shell. And we had promised too much: a `name` with dots can be an address, and `-1` an option. Both are refused now, and the
  contract says what a name can still be.
- **Removed checks:** 43, one at a time; 39 were noticed, and the other four have tests now.
- **Not tried yet:** how it feels to read twenty scripts one after the other.
- **Verdict:** ready; the owner confirmed the five decisions on 2026-12-31
