---
type: plan
title: Contract and decisions
status: complete
created: 2026-12-28
updated: 2026-12-28
scope: [contract, policy, input]
related: [roadmap, design]
---

# Plan: Contract and decisions

**Goal:** the first operation, `host.disk_usage`, is described in a versioned
contract, and one pure function decides for any request whether it may run.
**Roadmap:** phase 1, plan 1

## Starting point

`src/core` holds only `text/terminal-safe.ts`. There is no session, warrant,
operation or input parsing. Nothing in this plan can be used from the command
line yet; plans 2 to 4 build on it.

## Decisions

Confirmed with the owner on 2026-12-28; reasons in [design](../../design.md#decisions):

- **Locked answers `locked` to every well-formed request.**
- **`denied` never says why.** The reason is a separate value for the operator.
- **No idle lock.** A session is open until its end or a lock.
- **"No end" is written out** (`'never'`). A missing end is refused.

Proposed here and confirmed by the owner on 2026-12-28:

- **A malformed request is `invalid`, locked or not.** Wrong shape, unknown
  field or an illegal name reveals only the published format.
- **One warrant must cover the whole request.** Operation, target and arguments
  are never put together from two warrants.
- **Our own small schema module, not a port.** agent-hub's library drops unknown
  fields and relies on casts and `any`. We need objects, strings, integers,
  literals and lists, in one direction.

## How a request is decided

| Step | Question | If not |
| ---: | --- | --- |
| 1 | Is it well-formed: known fields only, legal names, within limits? | `invalid` |
| 2 | Is the session open, and is now before its end? | `locked` |
| 3 | Does a current warrant of this client, in this environment, cover the operation? | `denied` |
| 4 | Do the arguments fit the operation's schema? | `invalid` |
| 5 | Does one of those warrants also cover the target and the arguments? | `denied` |
| | | `allowed`, with a permit |

Step 4 comes after step 3, so that a client learns nothing about operations it
has no warrant for.

A **permit** is the proof of an `allowed`. Only the decision can create one: a
copy, a clone or a look-alike is refused by the compiler and at run time (tried
on 2026-12-28 on Node 26.15.1). In plan 2 the broker will accept nothing else. It
protects against our own mistakes, not against hostile code in the same process.

## Security

- **The attacker controls** every byte of the request, how often it is sent and
  the names in it. Not: the client identity, the time, the session, the warrants.
  Those are arguments the service supplies.
- **Must never happen:** `allowed` with a missing, unknown, expired or invalid
  value; an answer that tells an unknown target from a forbidden one; a name such
  as `constructor` or `__proto__` found in a lookup by accident.
- **How:** exact comparison against lists in a `Map` or array, no patterns or
  prefixes. Time checks are written as "now is before the end", which is false
  for a broken clock value too.

## Tasks

- [x] **1. Contract and fixture**
  - Files: `contracts/v1/host.disk_usage.md`, `tests/fixtures/v1/host.disk_usage.json`
  - Do: describe the request (`operation`, `target`, `arguments.mount`), the
    limits of each field, the decisions, and the result (`mount`, `total_bytes`,
    `available_bytes`, `measured_at` in UTC with milliseconds). Cases: allowed for
    `web-01`; locked; unauthorized target; unknown target; unknown operation;
    expired warrant; unknown field; missing argument. Each says whether the broker
    may be called. Times and ids are matching rules.
  - Proof: a unit test reads every case; task 3 runs them
- [x] **2. Schemas**
  - Files: `src/core/schema/`, one exception in `tests/guards/type-safety.test.ts`
    if the object type can't be built without a cast
  - Do: parse a value into a typed one or a list of problems, with JSON Schema
    output for the MCP tools. Unknown fields are refused. A problem names a field
    we declared, never the value received.
  - Proof: table tests per kind, including `__proto__`, `constructor`, inherited
    fields, wrong types, limits, fractions and integers beyond 2^53
- [x] **3. Decision**
  - Files: `src/core/policy/` (`session.ts`, `warrant.ts`, `permit.ts`, `decide.ts`),
    `src/core/operations/disk-usage.ts`
  - Do: the five steps above. The answer for the client and the reason for the
    operator are separate fields.
  - Proof: the fixture cases; a test over **every combination** of session,
    client, environment, operation, target, mount and time that allows exactly the
    ones a warrant covers; two warrants that would only cover a request together;
    the exact millisecond of an end; `NaN` as time; type tests for the permit
- [x] **4. Strict JSON**
  - Files: `src/core/json/`
  - Do: refuse what `JSON.parse` accepts silently: duplicate keys (also when
    written with escapes), numbers that become infinite, broken Unicode, too much
    depth or length. The limits are arguments.
  - Proof: table tests, and random valid documents that must give the same value
    as `JSON.parse`
- [x] **5. Try to break it:** remove each check in turn and confirm that a test
  fails; record the result here
- [x] **Docs:** `src/core` areas and the decision order in `docs/design.md`
- [x] **Roadmap review:** pending plans and phases checked against what was learned

## Not in this plan

- Job ids, states such as `running` and `cancelled`, idempotency, the fake broker
  and the check at the moment of use: plan 2
- The format of MCP messages and how decisions appear in them: plan 3
- Unlocking, real identities, who asked for a job, storage, audit log: phase 2
- Vaults and their sync: [phase 4](../../roadmap.md#phases) or later

## Changes while building

All on 2026-12-28.

- **`src/kit` for reusable modules.** The owner asked for modules that other
  projects can use. Schemas and strict JSON went to `src/kit/`, `text/` moved
  there from `src/core`, and `layering` keeps the modules apart. Reasons:
  [design](../../design.md#modules).
- **The permit class is in `decide.ts`,** not in a file of its own. Another file
  would have to export a way to create one.
- **A warrant holds allowances.** With separate lists of operations and targets, a
  grant for two pairs would have allowed all four combinations.
- **A restriction that names no argument refuses the request.** A misspelled one
  would otherwise be ignored.
- **No exception in `type-safety` was needed:** the object type comes from a check
  that every declared field is there.
- **"Now" that is not a finite number refuses,** also when the end is `never`.

**Result of task 5:** 53 changes, each removing or weakening one check, were
tried in a scratch copy. The first run found five gaps in the tests, now closed:
arguments allowed one by one, a locked session that carries an end, a field read
twice, broken Unicode under a loose pattern, a declared field named `__proto__`.
Two changes stay unnoticed because they alter no result: `!(now >= end)` for two
finite numbers, and the length test that only saves work.

## Review notes

- **Round 1.** Authority: two warrants could together have covered a request that
  neither allows; now one must cover all of it. Leaks: checking arguments before
  the warrant would have revealed which operations exist; order changed. Hostile
  input: names from `Object.prototype` in lookups; `Map` and own fields only.
- **Round 2.** Failure: a comparison written as "is it expired?" lets a broken
  time through; all checks are phrased the other way round. Kept in mind: "no end"
  could happen by leaving a value out; it must be written out. Contract: the
  expected job envelope belongs to plan 2, or the fixture would promise something
  that doesn't exist.
- **Round 3.** Platform: length limits count characters in `src/core`; the byte
  limit belongs where the bytes arrive, in plan 3. Scope: codecs, encoding and
  unions from agent-hub are not needed. Nothing else found.
- **Verdict:** ready; the owner confirmed the three proposed decisions on 2026-12-28.
