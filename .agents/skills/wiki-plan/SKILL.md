---
name: wiki-plan
description: >-
  Brainstorm, write, harden, update or close a tracked implementation plan in
  docs/plans/. Use whenever the user wants to plan work before building it:
  "let's plan X", "write a plan for", "how should we approach X", "attack this
  plan", and when a plan is finished and the roadmap needs its review. Trigger
  even without the word "skill".
---

# Plan a piece of work

Rules for files and status: [`docs/wiki-conventions.md`](../../../docs/wiki-conventions.md).
A plan delivers one row of the [roadmap](../../../docs/roadmap.md#plans).

## 1. Talk first

Don't open with a file.

1. Read the roadmap row, the matching sections of the
   [brief](../../../docs/project-brief.md) and the code it touches.
2. Find the decisions that shape the work: public contract, trust boundary, what
   is stored, what an attacker controls, what is left out.
3. Bring them to the user one by one, in plain words, with a recommendation and
   what it costs. Converge in chat before writing.

## 2. Write it

Copy [`template.md`](template.md) to `docs/plans/YYYYMM/plan-YYYYMMDD-<slug>.md`
with `status: draft`. Link to rules and docs, don't repeat them. Tasks are the
size of a commit, name their files and say how to prove they are done. Put the
riskiest task first. After each change of status run `npm run docs:index`.

## 3. Attack it

Go through every angle, fix what you find, and repeat until a full round finds
nothing new.

| Angle | Ask |
| --- | --- |
| Authority | Can the agent side reach, forge, replay or widen a grant? Is it checked again when it is used? |
| Hostile input | Every value from a client, script, target or file: size, duplicates, unknown fields, control characters? |
| Leaks | Can an error, a log line, timing or a different answer reveal a secret or someone else's job? |
| Races | Lock during a running job, two callers with one idempotency key, cancel against finish? |
| Failure | Crash halfway, a hung broker, lost connection, restart: does it fail closed, and is cleanup visible? |
| Unproven claims | Is each "can't happen" or "Node does X" shown this session, by a line or a run? |
| Contract | Are the contract, fixtures and tests complete enough for another implementation? |
| Platform | Windows, Linux, paths, encodings, line endings? |
| Scope | Is each task needed now, and is there a simpler way? |

Record the rounds under "Review notes" and end with **ready** or with the
decision you need from the user.

## 4. While building

Set `status: active`. Tick a task only when its proof exists and `npm run check`
is green. A change of design gets a dated note under "Changes while building"
and its own round of step 3.

## 5. Close it

1. Move what lasts into a reference doc or a contract (`wiki-doc`).
2. Do the [review after each plan](../../../docs/roadmap.md#after-each-plan):
   what was learned, which pending plans and phases it changes. Update them and
   add the row with the plan's id, also when nothing changed. Guard: `roadmap-review`.
3. Set `status: complete`, tell the user what the review changed, and agree on
   the next plan before starting it.

Commit only when asked.
