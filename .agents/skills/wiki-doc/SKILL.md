---
name: wiki-doc
description: >-
  Write or update a reference doc under docs/, or a contract under contracts/.
  Use when documenting how a part works or why it was decided: "document X",
  "update the docs", "explain how X works in the docs", or for a plan's
  documentation task. Trigger even without the word "skill".
---

# Write a reference doc

Rules for files and frontmatter: [`docs/wiki-conventions.md`](../../../docs/wiki-conventions.md).

## Where it goes

| What | Where |
| --- | --- |
| public behaviour a client or operator relies on | `contracts/v1/`, with its fixture |
| a decision and its reason | [`docs/design.md`](../../../docs/design.md) |
| how to work on the code | [`docs/development.md`](../../../docs/development.md) |
| a rule every task needs and that is costly to break | [`AGENTS.md`](../../../AGENTS.md), in a line or two |
| a part big enough for its own page | `docs/<topic>.md`, and a row in "Read before you act" if it must be read first |

Edit the existing doc on a topic; never add a second one.

## How to write it

- Say how it works **now**. How it changed belongs in the plan.
- Check every statement against the code or a run in this session.
- Put a date and version on measured facts and on the behaviour of other programs.
- Security docs say what is protected, against whom, and **what is not**. Never
  claim more than a test or a measurement shows.
- Plain words, short sections. Link instead of repeating.

## Before you finish

Update `updated`, link the plan or audit in `related`, then run
`npm run docs:index` and `node scripts/test.ts docs`. Commit only when asked.
