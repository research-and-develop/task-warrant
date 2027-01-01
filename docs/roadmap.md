---
type: reference
title: Roadmap
updated: 2027-01-01
scope: [planning]
related: [project-brief, design, plan-20261228-contract-and-decisions, plan-20261228-service-and-fake-broker]
---

# Roadmap

The phases come from the
[brief](project-brief.md#9-delivery-sequence-and-acceptance-tests). The owner
agreed to the split of phase 1 and to the review rule on 2026-12-28.

## Phases

| Phase | Result | Done when | State |
| ---: | --- | --- | --- |
| 0 | Review and scaffold | conventions decided, every check green | complete |
| 1 | Demonstration with synthetic data | a real MCP client gets one disk report; locked, unauthorized and cancelled jobs are tested | complete |
| 2 | Operator controls: [sign-in](design.md#sign-in) in the terminal and on a local page, lock, audit log | wrong origin, replay, missing factor, expired session and cross-client access all fail | complete |
| 3 | [Trusted scripts](design.md#scripts-and-server-notes), with made-up secrets | only trusted bytes run, every change is detected, a lock stops all that a script started, a made-up secret doesn't show up in output or log | complete |
| 4 | The first real server | the [local vault](design.md#local-vault); SSH with a key that the script can use; the identity of the server is verified; a script studies it; [two decisions](design.md#open-decisions) made | built, its audit is open |
| 5 | The [protected mode](design.md#local-vault) | service, vault and running scripts are out of reach for programs of the operator's account | |
| 6 | Distribution | install, upgrade, rollback, restore and revocation tested | |

**The MVP is phases 1 to 4** (owner, 2026-12-28): agents run scripts that the operator trusts,
against a real server, with credentials from a local vault.

**Changed on 2026-12-31** (owner): phase 3 was isolation for scripts that nobody had read, and phase 5 the injection
of secrets. Trusted scripts with injected secrets are the core now, so the injection moved to phases 3
and 4, and phase 5 became the protected mode. Older reviews below use the old phases.

## Plans

Only the current phase is split into plans, and only the next plan is written
in detail. The rest stay a line here until their turn, because what we learn
will change them.

| # | Plan for phase 1 | Delivers |
| ---: | --- | --- |
| 1 | [Contract and decisions](plans/202612/plan-20261228-contract-and-decisions.md), complete | the `host.disk_usage` contract and fixtures, strict JSON, schemas, the pure policy decision |
| 2 | [Service and fake broker](plans/202612/plan-20261228-service-and-fake-broker.md), complete | sessions, jobs, idempotency, cancellation, the first [port](design.md#modules) (the broker) with a fake as its adapter, proof that a refused job never reaches it |
| 3 | [MCP server](plans/202612/plan-20261228-mcp-server.md), complete | `twarrant mcp --environment demo`: protocol 2026-07-28 and the older handshake, the five tools, only protocol on stdout |
| 4 | [Real clients and threat model](plans/202612/plan-20261228-real-clients-and-threat-model.md), complete | a repeatable check with Claude Code and Codex, every check on Linux too, the threat model, and an independent audit of phase 1 |

**Phase 2.** All five are complete, and an [audit](audits/202612/audit-20261230-phase-2.md) has looked at them together:

| # | Plan for phase 2 | Delivers |
| ---: | --- | --- |
| 1 | [The service on its own](plans/202612/plan-20261228-separate-service.md), complete | `twarrantd` runs apart from the agents; several clients connect, each known by something it can't just claim; a client that goes leaves the others alone; `twarrant status` and `lock` |
| 2 | [The audit log](plans/202612/plan-20261229-audit-log.md), complete | what happened survives a restart and a flood; a job that can't be recorded doesn't start; `twarrant audit`, also for a job that ended as `unknown` or never confirmed its end |
| 3 | [Sign-in in the terminal](plans/202612/plan-20261229-terminal-sign-in.md), complete | password, code and recovery codes; `twarrant unlock` opens a session for chosen warrants; a key made without a sign-in gives nothing |
| 4 | [Sign-in on a page](plans/202612/plan-20261229-sign-in-page.md), complete | the same on `localhost`, with a passkey as another second factor |
| 5 | [Notices](plans/202612/plan-20261230-notices.md), complete | `twarrant notices`: what the operator should hear of, from the audit log; the port for channels, with the terminal as its first adapter |

**Phase 3.** All three are complete, and an [audit](audits/202612/audit-20261231-phase-3.md) has looked at them together:

| # | Plan for phase 3 | Delivers |
| ---: | --- | --- |
| 1 | [Trust a script](plans/202612/plan-20261231-trust-a-script.md), complete | a script says what it needs; `twarrant trust` shows it or what changed; every later change is noticed |
| 2 | [Run a script](plans/202612/plan-20261231-run-a-script.md), complete | an environment with only what it needs, made-up secrets that don't show up in the output, limits, and a stop that reaches everything it started, on Windows too |
| 3 | [Agents run them](plans/202612/plan-20261231-agents-run-scripts.md), complete | an unlock opens every trusted script; the tools for agents, with output and errors; `twarrant help scripts`, which teaches an agent to write one; a try with real clients |

**Phase 4.** Agreed with the owner on 2026-12-31:

| # | Plan for phase 4 | Delivers |
| ---: | --- | --- |
| 1 | [The first real server](plans/202612/plan-20261231-first-real-server.md), complete | the vault with servers, logins and secrets; scripts log in over SSH and never see the key; the identity of the server is verified |
| 2 | [Study and secure a server](plans/202612/plan-20261231-study-and-secure-a-server.md), complete | the script that studies a server, and its overview; a check of its security and a script that puts it right, without locking anybody out |
| 3 | [Many servers](plans/202701/plan-20270101-many-servers.md), complete | one call for several servers; choosing servers at the unlock |
| 4 | [Secrets over time](plans/202701/plan-20270101-secrets-over-time.md), complete | an end date with a notice before it; backup and restoring |

## Kept in mind

Wanted later, not planned yet. Each plan checks that it doesn't block them.

- **Agents on servers** that work for months without an operator present, such as
  one that checks disks, updates, logs or a database when someone asks.
- **Remote control** of sessions, so an operator can unlock, lock and look from
  another machine; [Telegram](design.md#telegram) as the first channel.
- **Notices**, first of all before a secret ends.
- **Several people** using one agent.
- **[Shared vaults](design.md#shared-vaults)** without a central server.
- **[A library of scripts](design.md#scripts-and-server-notes)** with an overview
  of each server, in a private repository of its own.

Proposed places: the port for operator channels came with phase 2. Telegram is one more
adapter, once the vault of phase 4 can keep its token. The
[local vault](design.md#local-vault) and the end of a secret come with the first
real target in phase 4, its backup next, and sharing after that. Phase 5 starts
with a trial of the protected mode on Windows, and then builds it.

## After each plan

A plan is not complete until the plans after it have been looked at again:

1. List what was learned, decided differently, left out or discovered.
2. Check each pending plan and the later phases against that list, and update them.
3. Add a row to [Reviews](#reviews) that links the plan by its id, also when
   nothing changed. Guard: `roadmap-review`.
4. Confirm the next plan with the owner before starting it.

## Reviews

| Date | Finished | What it changed |
| --- | --- | --- |
| 2026-12-24 | Scaffold | first draft of this roadmap |
| 2026-12-28 | [plan-20261228-contract-and-decisions](plans/202612/plan-20261228-contract-and-decisions.md) | Plan 2: the broker is the first port; the service refuses two operations with one name, checks results against the operation's schema, and the job envelope joins the contract. Plan 3: byte limit before `parseJson`; tools take their JSON Schema from the operations. Plan 4: unchanged. Phases 2 and 4: notices, Telegram, the end of a secret and shared vaults placed as proposals |
| 2026-12-28 | [plan-20261228-service-and-fake-broker](plans/202612/plan-20261228-service-and-fake-broker.md) | Plan 3: is handed one client's object only, takes the input schemas from `src/core/jobs/client-side.ts`, runs the `jobs` cases over stdio, and locks when its input closes. Plan 4: the threat model includes a client that floods the journal. Phase 2: the audit log must survive that flood. Phase 3: a broker in its own process needs a proof other than the permit. Phases 4 to 6: unchanged |
| 2026-12-28 | [plan-20261228-mcp-server](plans/202612/plan-20261228-mcp-server.md) | Plan 4: no longer builds the command, adds the Linux run with Node 26, and the threat model covers a client that stops reading. Phase 2: the client process and the service process both need the writer from `src/cli/stdio.ts`, so it moves to a shared place then; a client that goes must not lock the session of others; the tools already wait for each answer, so a connection fits in between; who the client is must be settled before `forClient`. Phases 3 to 6: unchanged |
| 2026-12-28 | [plan-20261228-real-clients-and-threat-model](plans/202612/plan-20261228-real-clients-and-threat-model.md) | Phase 1 is complete: a real client gets its report, and locked, unauthorized and cancelled jobs are tested. Phase 2: a first split is proposed; warrants are checked strictly when a session opens; the audit log writes before it returns; the operator can see jobs that never confirmed their end; the service can't count on a clean end of a client, because Codex doesn't give one. Every phase: new ways in go into the threat model, and an audit ends the phase. Phases 3 to 6: unchanged |
| 2026-12-29 | [plan-20261228-separate-service](plans/202612/plan-20261228-separate-service.md) | Plan 2: SQLite is already used for the lock of the service, so it is the first candidate for the log; the log has to answer what became of an `unknown` job, and which jobs never confirmed. Plan 3: warrants are chosen for named agents at the unlock, so that an agent that makes itself a key gains nothing; the demo no longer has to be restarted after a lock; the sign-in can't come over the pipe alone, because every program of the account can read the operator's key. Plan 4: unchanged. Phase 3: a service that is killed must not leave scripts running. Phase 4: the protected mode moves the folder and the start of the service out of the account. Phases 5 and 6: an update must work while old agents still run, which `lock` and the `version` answer allow |
| 2026-12-29 | [plan-20261229-audit-log](plans/202612/plan-20261229-audit-log.md) | Plan 3: writes to the log who signed in, with which factor, and what was unlocked; failed attempts are counted like refusals, because anybody can cause them; the first new fields need a way to bring an existing log to the next version. Plan 4, the page on `localhost`, is new. Plan 5: notices before a share is full and after lost entries. Phase 3: the hash of a script joins the job. Phase 4: the protected mode moves the log out of the account, so `twarrant audit` then needs another way to it, and writing gets a thread of its own, so that a disk that hangs can't hold up a lock. Phase 5: an agent can't look up what became of an `unknown` job, only the operator can; before an operation changes something, that has to be settled. Phase 6: unchanged |
| 2026-12-29 | [plan-20261229-terminal-sign-in](plans/202612/plan-20261229-terminal-sign-in.md) | Plan 4: the page only has to sign in; the offer and the question stay in the terminal that asked, as the brief wants. The check, the pause and the file are ready for it: a passkey is one more second factor in the seal. It must not bring a way around the limits, and a code typed on a false page is worth as much as one typed at a false prompt. Plan 5: notices for wrong codes with the right password, for a changed sign-in and for a new agent. Phase 3: unchanged. Phase 4: the key of the vault goes into the seal, so that a sign-in made anew doesn't open it, and starting over then loses the secrets, which setup has to say; what an agent may be given comes from the operator instead of the demo; the protected mode ends the ways around the sign-in. Phase 5: an approval asks for a fresh sign-in, for which only a new purpose is missing. Phase 6: the winpty advice has to be tried with the installed package |
| 2026-12-29 | [plan-20261229-sign-in-page](plans/202612/plan-20261229-sign-in-page.md) | Plan 5: notices also for a new or removed passkey, and for a wrong passkey with the right password; they must not open the browser, which is the only program we start. The page stays for the sign-in alone: a notice may point to the terminal, not to an address, or people learn to click on one. Phase 3: unchanged; the ban on starting programs has one exception now, and scripts need their own. Phase 4: the key of the vault goes into the same seal, which has a version for new fields now; whether a passkey can also seal it is to be looked at; in the protected mode the port is held from the start of the computer, which ends the false page before the service runs. Phase 5: an approval can ask for a passkey, with a new purpose. Phase 6: an update has to say that a passkey ends the way back to an older version, and `npm run check` needs a browser |
| 2026-12-30 | [plan-20261230-notices](plans/202612/plan-20261230-notices.md) | Phase 2 is complete. Phase 3: a script that is refused or doesn't stop is told like a job, so nothing new is needed. Phase 4: the protected mode takes the log out of the account, and `twarrant notices` then needs the same way to it as `twarrant audit`; the end of a secret becomes a new kind of notice; Telegram becomes a channel once its token has a place. Phase 5: a request for an approval is something a channel has to answer, and the port can only tell today. Phase 6: the program that tells notices has to be started with the service, or nobody runs it |
| 2026-12-31 | [plan-20261231-trust-a-script](plans/202612/plan-20261231-trust-a-script.md) | Plan 2: takes the copy, never the file in the repository; a script gets only the files that it names; on Windows a job object made by PowerShell stops all that it started, on Linux the process group and a mark in the environment; an argument that is the name of one of its variables may have to be refused; it needs the one place that may start programs besides the browser. Plan 3: a warrant names scripts, and whether a new version reaches an agent at work has to be decided; `changes` decides the level; the refusals and jobs in the log get the checksum. Phase 4: a secret is named by its variable and looked up for the target, so the vault keeps both; the study of a server is the first script of the owner. Phase 5: the command can't read our folder then, so the list has to come from the service. Phase 6: unchanged |
| 2026-12-31 | [plan-20261231-run-a-script](plans/202612/plan-20261231-run-a-script.md) | Plan 3: a script becomes one more adapter behind the broker, and its deadline is that of its `minutes`, not the 30 seconds of a job; the answer of a job gets output, errors and exit code, also when it failed; a run that isn't all gone is a stop that was not confirmed; nobody has run one inside `twarrantd` yet, where a lock has to stop several at once; how much output helps an agent is to be seen with real clients; the size of an answer has to fit into a message. Phase 4: `ssh` finds no key by itself any more, so the key of a target goes to it through its own settings, which are there already on Linux; what a script started on a server goes on after a stop here; the vault refuses secrets that are too short to be hidden; made-up values stay for `twarrant try`. Phase 5: a namespace or a control group on Linux closes the gaps of the guard, and the account of its own ends the ways to the operator's keys. Phase 6: says that scripts need Git for Windows, and that macOS can't run them yet |
| 2026-12-31 | [plan-20261231-agents-run-scripts](plans/202612/plan-20261231-agents-run-scripts.md) | **Phase 3 is complete.** Phase 4: the targets come from the vault instead of two fixed names, and `src/demo/` has to become that; a permission already names targets, so choosing by server only needs an option of `unlock`; the source of made-up secrets is replaced by the vault at one place; both real clients wrote a script that logs in over `ssh` when asked for a server, each in its own way, so the guide needs one way for the key, the user and the identity of a server; a script over many servers takes three calls for each, so one call for several is worth its place; what a script started on a server goes on after a stop here, and `may_still_run` can't know it. Phase 5: the guard on Linux and the reading of our keys by other programs stay as they are until then. Phase 6: on Windows a data folder with letters foreign to its language can't run scripts, see the [audit](audits/202612/audit-20261231-phase-3.md) |
| 2026-12-31 | [plan-20261231-first-real-server](plans/202612/plan-20261231-first-real-server.md) | Plan 2: the script that studies a server is the first with `login: ssh` for a real one; a script that secures a server has to prove a second login before it changes anything about logins, and can use the block for a new user as its model; what one server lacks is only seen in `twarrant servers`. Plan 3: `targets` in a permission already takes names, and an offer names up to twenty servers, so choosing needs an option and a shorter way to show many; one call for several servers has to say for each what became of it. Plan 4: the vault is one file and its key lies in the seal, so a backup needs both, and a key of its own; an end date is one more field beside a secret, which needs version 2 of the vault. Phase 5: the trial on Windows comes first there; the port that leads to a key on Windows, and the vault in memory, are what the protected mode has to take out of reach. Phase 6: the owner has to be told when `ssh` is too old, which `servers add` does now |
| 2027-01-01 | [plan-20261231-study-and-secure-a-server](plans/202612/plan-20261231-study-and-secure-a-server.md) | Plan 3: `study-server` and `check-server` only read, so they are the first to run over many servers; their output of up to 20 KiB each is too much for one answer about many, so it needs a short form with the problems only; `secure-logins` and `automatic-updates` stay one server after another, so that a mistake hits one. Plan 4: unchanged. Kept in mind: a check every week needs only `check-server`, which changes nothing. Phase 5: an agent that may run `secure-logins` can also undo it, which a request for an approval would catch. Phase 6: whoever installs the package has the library in it, but no short command that trusts it; an update shows changed scripts as `CHANGED`. Every script that decides who stays in, or what is safe, gets an independent review that tries things: two of them found eighteen faults that our own trials had missed |
| 2027-01-01 | [plan-20270101-many-servers](plans/202701/plan-20270101-many-servers.md) | Plan 4: unchanged. A secret that ends has to be seen for many servers at once, in the same short form as `check-server`. New and without a place yet: adding many servers at once, because each needs its block pasted, which is fine for 6 and not for 100. Kept in mind: scripts that change something still go to one server after another; labels for servers once patterns are not enough. Phase 5: the answer about many servers is made from text that servers wrote, and a server that lies can only lie about itself. Phase 6: the trial on two virtual machines took one command to set up and found what containers can't show, so it is worth repeating before a release |
| 2027-01-01 | [plan-20270101-secrets-over-time](plans/202701/plan-20270101-secrets-over-time.md) | **All plans of phase 4 are built.** Its audit comes next, and looks above all at the vault, the recovery key and the restore. Phase 5: the service never touches the folder of the backup, so it can move to another account, but the commands then need another way to the copies that it lays ready. Phase 6: an older TaskWarrant calls a newer vault damaged, so an upgrade has to say that there is no way back without a backup. Sharing a vault: a restore on a second computer makes a copy that goes its own way, which is not sharing. Without a place yet: adding many servers at once, and new keys for all servers after a theft. To be tried once somebody has it: OneDrive |
