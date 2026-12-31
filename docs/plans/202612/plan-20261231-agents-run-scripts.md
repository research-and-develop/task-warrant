---
type: plan
title: Agents run scripts
status: complete
created: 2026-12-31
updated: 2026-12-31
scope: [scripts, agents, warrants, mcp, security]
related: [roadmap, design, threat-model, plan-20261231-run-a-script]
---

# Plan: Agents run scripts

**Goal:** after one `twarrant unlock` your agents see every script that you trust, run it on a target and get its output. An
agent that has never seen TaskWarrant learns from one command how to write a new one. The secrets are still made up.
**Roadmap:** phase 3, plan 3, the last one of the phase

## Starting point

- A trusted script [runs and ends completely](../../../src/runner/run-script.ts), but only for you, with `twarrant try`.
- Agents have [five tools](../../../src/mcp/tools.ts). They only know one built-in example, `host.disk_usage`, which runs nothing.
- An unlock gives each agent [the same fixed list](../../../src/demo/index.ts).
- A job may take [30 seconds](../../../src/service/limits.ts), and an agent learns [two words](../../../src/core/jobs/state.ts) about one that failed.
- The [standard for scripts](../../../contracts/v1/scripts.md) is complete, but it is written for this repository, and the npm package doesn't
  contain it. An agent in your repository of scripts can't find it.

Tried on 2026-12-31, all scripts inside one process, as `twarrantd` will do it:

| Tried | Windows | Linux |
| --- | --- | --- |
| 16 short scripts at once, until the last one was back | 0.8 s | 0.2 s |
| 16 stopped at once while they slept, until all were gone | 0.1 s | 0.1 s |
| 16 stopped at once, each with 900 KB printed | 0.2 s | 0.3 s |
| The longest time that the service could do nothing else meanwhile | 0.1 s | 0.2 s |

So the service can run them itself, and the five seconds that a stop may take are enough. **One thing would have broken:** output full of
special characters becomes 384 KiB on the way to the agent's side, and a message there may have 256 KiB.

## Decisions

Confirmed by the owner on 2026-12-31:

1. **An unlock opens every trusted script,** those that change something included. Choosing is possible, not necessary.
2. **A new version counts at once,** without another unlock. A job that runs already ends with the version it began with.
3. **What an agent sees.** Before: name, purpose, what it changes, arguments, minutes, names of the secrets. Afterwards: how it ended, the exit
   code, output and errors, also when it failed, and whether something may still run. Not the code. `twarrant trust` reminds you that
   agents see all that a script prints.
4. **The command line teaches agents how to write a script.**

Confirmed by the owner on 2026-12-31, after the plan was written:

5. **`twarrant help scripts` prints that guide,** a page of plain text. Agents hear of it by themselves: in what the
   five tools say about themselves, in `twarrant --help`, and wherever a script is wrong. It ends with a line for the `AGENTS.md` of your repository of scripts.
6. **Scripts are the only thing that agents can run.** The built-in example goes, and the tools speak of scripts instead of
   operations. Nothing is published yet, so this is the cheapest moment for it.
7. **Two ways to open less:** `twarrant unlock --read-only`, and `--only disk-report,hello-world`. Each holds for that
   unlock; the next one opens everything again. Choosing by server comes in phase 4, with real servers.
8. **`twarrant untrust` also stops that script** where it is running. Whoever takes trust away doesn't want it to go on.
9. **A script that changes something runs once at a time on a target.** Two agents that pack the same old notes at the same moment could
   destroy them. The second one is told `busy` and tries again. Scripts that only read may overlap, on one target and on many.
10. **Until phase 4 the targets are two names, `web-01` and `db-01`, and the script runs on your PC.** It gets the name and made-up secrets, so it reaches no server. **But
    it really runs:** one that deletes files deletes them here.

*Defaults,* cheap to change:

- 16 scripts at once for each agent, 32 for all together.
- An agent gets up to 24 KiB of output and 8 KiB of errors, beginning and end. That is less than the 48 KiB that `try` shows today:
  Claude Code warns above 10,000 tokens per answer, and keeps very long ones out of the conversation. Real clients decide the final number, and `try` then shows the same.
- An agent waits up to 45 seconds in one call instead of ten, because scripts may take an hour. Also to be tried with real clients.

## How it works

1. **List.** `twarrant_scripts_list` gives what is open for this agent now, 50 per answer: `script`, `version` (the beginning of the checksum), `about`,
   `changes`, `minutes`, `secrets`, `targets`, and the arguments in the words of the standard, such as `"limit": "number 1 100"`.
2. **Plan.** `twarrant_jobs_plan` checks script, target and arguments, does nothing, and remembers the version.
3. **Run.** Everything is checked again. If another version is trusted by now, the answer is `outdated`: plan again. So what an
   agent looked at is what runs. The job is in the log, with the checksum, before the script starts.
4. **Status.** `running` until nothing of it runs any more. Then:

| `status` | Means | `code` |
| --- | --- | --- |
| `succeeded` | exit code 0 | |
| `failed` | it ran and failed, or was ended by a limit | `exit_code`, `timed_out`, `too_much_output` |
| `failed` | it never began, and why | `no_secret`, `no_program`, `no_folder`, `no_stop`, `copy_damaged` |
| `cancelled` | the agent or the end of the permission stopped it | |

All of them have `exit_code`, `output`, `errors` and `may_still_run`. Today a job that is out of time ends before its script has: now it waits up to
five seconds for that, because what a script printed last says where it hung.

**A permission** is no longer a list of operations with values, but three things: which scripts (`all` or names), whether they may change something, and which targets.
It is compared with the trusted scripts at each call. That is what makes a new version count at once, and it also keeps `--read-only` true when a new
version of an open script begins to change something.

## Security

What an attacker controls: every call of an agent, the files in the repository, what a script prints as far as a server decides it, and any program under your account.

| Attack | Answer |
| --- | --- |
| An agent changes a trusted script and runs it | the copy that you trusted runs. `version` and `twarrant scripts` show that it isn't the changed one |
| A script gets more rights by a new version | nothing counts before you have read the change. With `--read-only` or `--only` the limits stay |
| A new version is trusted between plan and run | `outdated`, and nothing starts |
| Our copy was changed on the disk | read and compared again right before each run: `copy_damaged` |
| Find out which scripts exist | `denied` is the same for one that isn't trusted, isn't open or doesn't exist. `busy` can show that somebody else runs one |
| Go on after a lock, an `untrust`, the end of the permission or its minutes | all four stop it the same way. If something may still run, the agent, the log and the notices say so |
| Use up all 32 places | 16 per agent, and a script that leaves something behind frees its place, but stays marked in the log |
| Break the connection with special characters | the limit of a message follows from the largest answer, and a test sends several of those at once |
| Text of a server gives the agent orders | **not stopped,** as for everything an agent reads. The tools call the output data, not instructions, and the permission holds whatever the agent believes |
| Read a password that TaskWarrant didn't inject | **not stopped.** Hence the reminder when you trust a script |
| `twarrant mcp --environment demo`, which is open without a sign-in, runs your scripts | it can't: it has made-up answers only, and nothing in it can start a program. A guard checks that |

## Tasks

- [x] **1. The guide,** first, because it depends on nothing else here and you can use it at once
  - Files: `src/cli/guide.ts`, `src/cli/main.ts`, `src/cli/usage.ts`, `src/cli/commands/scripts.ts`, `contracts/v1/cli.md`
  - Do: look first what exists, the first lines with every key, a whole example, the rules that matter most, how to test it with
    made-up values, `twarrant scripts <folder>` to check it, and what the user has to do. At most 120 lines
  - Proof: the example passes our own check and runs; a test compares keys, kinds and limits with the code, so the guide can't become wrong unnoticed
- [x] **2. Permission and decision** for scripts instead of operations
  - Files: `src/core/policy/`, `src/core/jobs/`, `contracts/v1/jobs.md`, fixtures; `contracts/v1/host.disk_usage.md` goes
  - Proof: fixtures for each step of the decision, with a new version, `--read-only` and `--only`
- [x] **3. The service runs them**
  - Files: `src/service/`, `src/broker/`, `src/runner/`, `src/scripts/`, `src/daemon/`, guard `layering`
  - Do: trusted scripts looked up at each call; the time limit of the script; output also after a stop; places per agent, in all and per target
  - Proof, on Windows and Linux: 32 at once and one lock, nothing goes on; the service killed; a version trusted while the old one runs and
    between plan and run; `untrust` during a run; a copy changed on the disk; something that stays alive
- [x] **4. The tools and the way to them**
  - Files: `src/mcp/tools.ts`, `src/link/`, `src/demo/`, `contracts/v1/mcp.md`, fixtures
  - Proof: the largest possible answer arrives, several at once; 500 scripts can be listed; no answer contains a secret, a path or the code
- [x] **5. The log** gets the checksum and the exit code
  - Files: `src/audit/`, `src/core/journal/`, `src/cli/audit-text.ts`, `contracts/v1/audit.md`
  - Proof: logs of all earlier versions are read and brought up to date; output and arguments are never in one
- [x] **6. `unlock`, `trust`, `untrust`** for you
  - Files: `src/cli/commands/`, `src/daemon/desk.ts`, `src/daemon/script-desk.ts`, `contracts/v1/service.md`, `contracts/v1/scripts.md`
  - Do: `unlock` shows how many scripts open, which of them change something, and that later ones count too; `trust` has the reminder and says for whom a
    script is open now
  - Proof: a real terminal, both ways to open less, no script trusted yet, damaged list
- [x] **7. Real clients,** with your quota
  - Files: `scripts/clients.ts`, `scripts/lib/`
  - Do: Claude Code and Codex run a good, a failing, a hanging and a forbidden script. Then each writes a new one, and is told no more than "use TaskWarrant"
  - Proof: the new scripts pass our check; sizes and waiting times are measured, and the defaults above settled
- [x] **Docs:** design, threat model with the table above, README, `AGENTS.md`
- [x] **Audit of phase 3** by people who haven't written it, as after phases 1 and 2
- [x] **Roadmap review**

## Not in this plan

- **Phase 4:** real servers and secrets, SSH, choosing by server, the script that studies a server
- Showing more of a long output than its beginning and end, or the output of a script that still runs: when it is missed
- Limits on how often an agent may run a script, and an approval for each run: when it is missed
- `twarrant try` for a script that isn't trusted yet: an agent can start its own file by itself, without us

## Changes while building

- **More at once,** on the wish of the owner, who wants to look at many servers together: 16 per agent and 32 in all, instead of 4 and 16. Tried with 32: on
  Windows all are back after 1.3 s and take 32 MiB of memory each, and a stop takes 0.1 s. With 64 the service could do nothing else for 1.5 s.
- **The tools name the whole command for the guide.** `twarrant` is no command before it is installed, so an agent could not have found it.
- **Codex on Windows needed its own sandbox** for the try, or it could neither read the guide nor write a file.
- **The guide says that no login of the user works in a script.** One of the new scripts counted on one.
- **The steps of the decision have unit tests instead of a fixture,** because most of them need an unlock that the demo doesn't have.
- **One call for several targets** comes with real servers in phase 4. Until then an agent asks once for each.

## Review notes

- **Round 1, all angles:** the message limit would have cut the connection. A changing script could have run twice at once. An agent that edits a script would have believed
  that its version runs: hence `version`. The demo that is open without a sign-in must never reach real scripts.
- **Round 2, over the changes:** a script that leaves something behind would have kept its place for ever. A new version could have slipped through `--read-only`, if the permission had been
  settled at the unlock. A job out of time would have ended without its output. Ten seconds of waiting would have meant 360 calls for a script of an hour.
- **Round 3:** nothing new.
- **Real clients:** the models of Claude Code and Codex saw all of the 24 and 8 KiB, and what was left out. Both waited 45 seconds without trouble. Each wrote a script that our
  check accepts, told no more than the name TaskWarrant. Nobody trusted or ran these.
- **Round 4, over the finished code:** the [audit](../../audits/202612/audit-20261231-phase-3.md), twelve findings.
- **Removed checks:** 29, one at a time; 28 were noticed, and the last has a test now.
- **Verdict:** ready; the owner confirmed all ten decisions on 2026-12-31
