---
type: plan
title: Run a script
status: complete
created: 2026-12-31
updated: 2026-12-31
scope: [scripts, running, secrets, security]
related: [roadmap, design, threat-model, plan-20261231-trust-a-script]
---

# Plan: Run a script

**Goal:** TaskWarrant runs a trusted script with the secrets it names and little else, hides them in what it prints, and
stops it together with everything it started. You can try it yourself with `twarrant try`. The secrets are made up.
**Roadmap:** phase 3, plan 2

## Starting point

- Which scripts are trusted, with a checked copy of each: [`src/scripts`](../../../src/scripts/library.ts).
- What a script may ask for: the [standard](../../../contracts/v1/scripts.md). It says nothing yet about running.
- A [job](../../../src/service/job.ts) already has a deadline and a stop, and waits five seconds for the word that nothing runs any more.
- Only [`src/opener`](../../../src/opener/index.ts) may start a program, and only the browser.

Tried on 2026-12-31, with Node 26.15.1 on Windows and 24.16.0 on Linux:

| Tried | Result |
| --- | --- |
| Windows: a small helper in the PowerShell that comes with it puts itself and the script into a job object | 3 MB of random bytes and the exit code arrive unchanged; eight at once took 0.5 s |
| The helper's text on the command line instead of in a file, which a policy may forbid | works, 0.4 to 0.9 s |
| The service is killed while a script runs, Windows | the script and what it started in the background are gone within 0.8 s: the helper watches the service |
| The same on Linux, with a small guard process beside the script | gone within 1.2 s, also what had made a session of its own |
| Folders of the operator, such as `USERPROFILE` | Windows adds them by itself when they are missing. Set to another folder, they stay hidden |
| A password inside an encoded header, as `curl -v` shows it | found at each position it can have |
| A Node script in a folder below a `package.json` | **takes its settings from there,** and failed |

## Decisions

Confirmed by the owner on 2026-12-31:

1. **`twarrant try <script>` runs a trusted script for you,** in your terminal and with made-up secrets. So you see
   what an agent will get before any agent can run one. It needs no sign-in, because it gives nothing that
   your account doesn't have. Agents get scripts in plan 3.
2. **A script finds nothing of yours by itself.** It gets its secrets, its arguments, the name of the target and a new empty folder as its
   home, which is deleted afterwards. So `ssh`, `git` or `docker` don't quietly use your own logins. It isn't
   a wall: a script that names your folder can still read it.
3. **It can use the programs that you can use.** It gets the `PATH` that the service was started with, so `docker` or `mysql` work without any
   setting. The other way, a fixed list of folders, would be stricter, and you would have to maintain it.
4. **An agent sees all that a script prints, errors and exit code too,** with secrets replaced by their names, such as
   `[DB_PASSWORD]`. Without the errors it couldn't repair anything. What we can't recognise, such as a password printed backwards, stays visible.
5. **A script has one minute, or says how many it needs:** a new optional line `# minutes: 15`, up to 60, which you see when
   you trust it. After that it is stopped.
6. **A stop is immediate,** also in the middle of a change. A lock means now, and a script that may finish first
   could take its time. So the standard tells authors that a script must be able to run again after it was cut off.

*Defaults,* cheap to change:

- At most 1 MiB of output, then the script is stopped. An agent gets up to 64 KiB of it: the beginning and the end, and
  how much is missing between them.
- No input: a script that asks a question gets no answer.
- UTF-8 for Bash, Python and Node, also on Windows.
- On Windows Bash is the one of Git, never the one of WSL, and `python3` never the placeholder of the Store.
- On macOS scripts don't run yet: the stop hasn't been tried there.

## How it runs

1. The copy is read and compared with its checksum. The arguments are checked against what the script allows.
2. A new folder gets the script, the files it names, and an empty `package.json`, so that Node looks no further for settings.
3. The environment is made from nothing: `PATH`, what the system needs, `TWARRANT_TARGET`, `ARG_…`, the secrets. None
   of it is ever written to a file or a command line.
4. The script starts inside its job object, or on Linux in its own group with a mark and a guard beside it.
5. It ends by itself, at its time limit, at a stop, with too much output, or with the service. **In each case everything it started is
   stopped before the result counts,** and then the folder is removed.
6. First the secrets are hidden, then the output is shortened. The other way round, half a secret could be left at the cut.

A secret is hidden as it is, in Base64, as in a web address, and as in JSON. Of one with several lines,
such as a key, each longer line is hidden too.

## Security

What an attacker controls: the arguments, within what the script allows; what the target answers, so a part of
the output; and any program under your account. The script itself was read and trusted.

| Attack | Answer |
| --- | --- |
| Run something that isn't trusted, or was changed | only a copy that fits its checksum, written anew for each run from the bytes that were checked |
| An argument with the name of a secret, which Bash would replace by its value when it reckons | refused, for each variable that the script gets |
| Read a secret in the output, by an error or a `curl -v` | hidden in both streams, before anything is shortened, logged or passed on |
| Go on after a lock, by a process in the background | job object, or group, mark and guard. If something still runs, the job says that the stop wasn't confirmed |
| Kill the service, so that nobody stops the script | the helper and the guard notice, and stop it |
| Put a program with a known name, such as `df.exe`, into the folder | the folder is new and holds only trusted files. Entries of `PATH` that depend on the current folder are left out |
| Fill the memory with output | stopped at 1 MiB |
| Escape sequences in the output | `try` escapes them, as everywhere |
| The helper is forbidden, as on some company computers | nothing runs, and the operator is told why. Never without a stop that works |
| Another program of your account reads the environment, or changes the folder during a run | **not stopped** in the [simple mode](../../design.md#local-vault), as for everything. The protected mode is for that |
| The script asks another service to start something: `docker run -d`, a scheduled task, `systemd-run` | **not stopped:** it isn't ours to end. Reading the script is the protection, and the standard forbids it |
| On Linux a process that makes its own session and also empties its environment | **not stopped,** for the same reason |

## Tasks

- [x] **1. Start and stop,** the riskiest part first
  - Files: `src/runner/`, guard `layering` (the second place that may start a program)
  - Do: helper and guard as tried, Bash, `sh`, Python and Node found by their full path
  - Proof, on Windows and Linux: nothing goes on after its own end, a stop, a time limit, too much output or a killed service,
    with children in the background and in their own session; a helper that can't start runs nothing
- [x] **2. What a script gets:** environment and folder
  - Files: `src/core/scripts/`, `src/runner/`
  - Proof: a script prints its whole environment, and only what is listed is there; no folder is left over, also after a
    killed service; a `package.json` above changes nothing; values with quotes, `$`, `%` and umlauts arrive unchanged
- [x] **3. Hide secrets, then shorten**
  - Files: `src/kit/hide/`
  - Proof: random secrets at random places, in each form and at each cut, never appear; 1 MiB with 20 secrets takes
    less than a second
- [x] **4. Arguments and time:** check values against the first lines, and the line `minutes`
  - Files: `src/core/scripts/header.ts`, `src/cli/script-text.ts`, `contracts/v1/scripts.md`, `tests/fixtures/v1/scripts.json`
  - Proof: fixtures; scripts that are trusted already stay trusted
- [x] **5. Where secrets come from:** a port, with made-up values as its first adapter
  - Files: `src/scripts/`, `src/demo/`
  - Do: asked for a target and a name. If one is missing, the script doesn't start
  - Proof: each run gets new values, and none is in a log, an error or a file
- [x] **6. `twarrant try <script> [--target <name>] [<argument>=<value>…]`**
  - Files: `src/cli/commands/try.ts`, `contracts/v1/cli.md`
  - Do: shows the output as an agent will get it. Ctrl+C stops everything
  - Proof: a real terminal, on both systems: good, failed, stopped, too long, not trusted, damaged
- [x] **Docs:** the standard gets a section on running, with an example that cleans up after itself; design; threat model with the table above; README
- [x] **Review by somebody who hasn't written it,** as in plan 1
- [x] **Roadmap review**

## Not in this plan

- **Plan 3:** scripts in warrants and for agents, the job's answer with output and exit code, the checksum in the log, the demo's
  disk report as a script, a try with real clients, the audit of the phase
- **Phase 4:** real secrets, SSH. A stop here doesn't end what a script started on a server over SSH, so that needs its
  own answer there. A secret that is too short to be hidden has to be refused when it is stored
- **Phase 5:** scripts under an account of their own
- Limits for memory, processor and disk; PowerShell scripts; input: with the first case that needs them

## Changes while building

- **One guard does it all on Linux.** It was to help only when the service is gone. Now it ends everything in each case, and proves before the start that it can.
- **Secrets are searched in the text as it reads after decoding.** A list of ways to write one was always missing some.
- **At a cut the beginning of a secret is hidden from 8 characters on,** not from 4: otherwise an agent could have guessed one letter by letter, by what is hidden.
- **Only names of secrets and arguments are refused as values,** not `HOME` and the like, which hold no secret.
- **`ssh` on Linux and `git` on Windows needed more than an empty home** to keep to decision 2.
- **The result says when its folder couldn't be removed.**

## Review notes

- **Round 1, all angles:** killing the service left scripts running: hence the helper that watches and the guard. Windows
  puts the folders of the operator back when they are missing, so leaving them out isn't enough. Shortening first could have
  cut a secret in two. An argument named like a secret could have revealed part of it.
- **Round 2, over the changes:** a Node script took settings from a folder above. The name of a file isn't in its checksum, so
  the copy gets a name that we choose. A missing helper must stop the run, not the protection.
- **Round 3:** nothing new.
- **Round 4, over the finished code, by a reviewer who had not written it:** twelve findings. On Windows the stop held in every try. On Linux `ssh` found the
  operator's keys, `ssh-agent` went on without a word, a process with an empty environment outlived a killed service, and after a stop
  the limit for output was gone. Three ways to write a secret in a web address were missed. Folders with `'` or `{a,b}` in their name broke Bash on
  Windows. Some names were not reserved, and a folder closed to writing stayed. All fixed, except for two that are limits
  now: on Linux a process that starts itself again without a pause, and packages of Node from a folder above.
- **Removed checks:** 50, one at a time; 40 were noticed, two make no difference, and the other eight have tests now.
- **Found by GitHub's Windows computer:** every run hung there. PowerShell searched its thousands of modules for `Add-Type`, in each run again. The helper
  does without modules now, which also halves its time here. The test program names what hangs from now on.
- **Not tried yet:** a computer whose policy forbids the helper, and MSYS2 instead of Git for Windows.
- **Verdict:** ready; the owner confirmed the six decisions on 2026-12-31
