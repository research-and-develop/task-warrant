---
type: reference
title: Roadmap
updated: 2026-12-28
scope: [planning]
related: [project-brief, design, plan-20261228-contract-and-decisions]
---

# Roadmap

The phases come from the
[brief](project-brief.md#9-delivery-sequence-and-acceptance-tests). The owner
agreed to the split of phase 1 and to the review rule on 2026-12-28.

## Phases

| Phase | Result | Done when | State |
| ---: | --- | --- | --- |
| 0 | Review and scaffold | conventions decided, every check green | scaffold ready |
| 1 | Demonstration with synthetic data | a real MCP client gets one disk report; locked, unauthorized and cancelled jobs are tested | next |
| 2 | Operator controls: sign-in page, password and passkey, lock, audit log | wrong origin, replay, missing factor, expired session and cross-client access all fail | |
| 3 | Isolated execution of scripts | two languages can request the same operation; other hosts, files and networks are out of reach | |
| 4 | First live, read-only target | transport, identity, isolation and cleanup verified; [two decisions](design.md#open-decisions) made | |
| 5 | Approved secret injection | every change to an approved script is detected | |
| 6 | Distribution | install, upgrade, rollback, restore and revocation tested | |

## Plans

Only the current phase is split into plans, and only the next plan is written
in detail. The rest stay a line here until their turn, because what we learn
will change them.

| # | Plan for phase 1 | Delivers |
| ---: | --- | --- |
| 1 | [Contract and decisions](plans/202612/plan-20261228-contract-and-decisions.md) | the `host.disk_usage` contract and fixtures, strict JSON, schemas, the pure policy decision |
| 2 | Service and fake broker | sessions, jobs, idempotency, cancellation, proof that a refused job never reaches the broker |
| 3 | MCP server | protocol 2026-07-28 and the older handshake, the five tools, only protocol on stdout |
| 4 | Demo and real clients | `twarrant mcp --environment demo`, checked with Claude Code and Codex, threat model written down |

## Kept in mind

Wanted later, not planned yet. Each plan checks that it doesn't block them.

- **Agents on servers** that work for months without an operator present, such as
  one that checks disks, updates, logs or a database when someone asks.
- **Remote control** of sessions, so an operator can unlock, lock and look from
  another machine.
- **Several people** using one agent.
- **[Several vaults](design.md#several-vaults)** on different machines.

They touch phase 2 (sessions without an end, who is asking) and phase 4 (vaults).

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
