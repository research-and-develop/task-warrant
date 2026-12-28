---
type: reference
title: Documentation conventions
updated: 2026-12-28
scope: [docs, skills]
related: [roadmap]
---

# Documentation conventions

How plans, audits and reference docs under `docs/` are named, filed and kept up
to date. The `wiki-plan`, `wiki-audit` and `wiki-doc` skills follow this.

## Where knowledge goes

| Kind | Holds | Where |
| --- | --- | --- |
| **Rules** | what every task needs | [`AGENTS.md`](../AGENTS.md) |
| **Procedures** | how to do a recurring job | [skills](#skills) |
| **Contracts** | public behaviour | `contracts/` |
| **Reference** | how it works now, and why | `docs/<topic>.md` |
| **Plan** | one piece of the [roadmap](roadmap.md), before and while it is built | `docs/plans/YYYYMM/plan-YYYYMMDD-<slug>.md` |
| **Audit** | a review at one point in time, tracked until every finding is closed | `docs/audits/YYYYMM/audit-YYYYMMDD-<slug>.md` |

Say a thing in one place and link to it from the others. A plan is never the
documentation: what lasts moves to a reference doc.

## Names and frontmatter

File names are lowercase kebab-case. Plans and audits carry the date they were
started and sit in the folder of its month. The file name without `.md` is the
document's **id**.

| Key | On | Value |
| --- | --- | --- |
| `type` | all | `plan`, `audit` or `reference` |
| `title` | all | a title for people |
| `status` | plan, audit | see [Status](#status) |
| `created` | plan, audit | `YYYY-MM-DD` |
| `updated` | all | `YYYY-MM-DD`, changed on every edit |
| `scope` | all | topics, as `[mcp, policy]` |
| `related` | all | ids, as `[design]` |

One line per key; no other keys. Guard: `docs-frontmatter`.

## Index

[`docs/README.md`](README.md) lists every document and contract. It is generated
from the frontmatter: run `npm run docs:index` after adding or changing one, and
never edit it by hand. Guard: `docs-index`.

## Status

| Plan | Meaning |
| --- | --- |
| `draft` | being designed |
| `active` | being built |
| `blocked` | waiting; the plan says for what |
| `complete` | accepted, checks green, docs written, [roadmap reviewed](roadmap.md#after-each-plan) |
| `superseded` | replaced; the successor is in `related` |

An audit is `open`, `resolved` (every finding closed) or `superseded`.

To find work in progress: `grep -rl '^status: active' docs/plans`.

## Skills

The only full copy of a skill is in `.agents/skills/<name>/`, which most agent
harnesses read. Claude Code reads only `.claude/skills/`, and symlinks are
unreliable on Windows, so `.claude/skills/<name>/SKILL.md` is a stub with the
same frontmatter that points at the full skill.

Edit only the full copy. If its frontmatter changes, copy that block to the
stub. Guard: `skills`.
