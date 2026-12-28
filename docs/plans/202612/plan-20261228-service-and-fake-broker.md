---
type: plan
title: Service and fake broker
status: complete
created: 2026-12-28
updated: 2026-12-28
scope: [service, jobs, broker]
related: [roadmap, design, plan-20261228-contract-and-decisions]
---

# Plan: Service and fake broker

**Goal:** a client can plan, run, watch and cancel a disk report on a synthetic
target, and an operator can lock at any moment. All of it in one process, tested
without a protocol.
**Roadmap:** phase 1, plan 2

## Starting point

`decide` (`src/core/policy/decide.ts`) turns a request into a permit or a refusal.
Nothing calls it, holds a session, runs a job or knows a target. The brief asks
for structured job states, retries that don't run twice, and cancellation
([section 8](../../project-brief.md#8-cli-and-mcp-usage)).

Tried on 2026-12-28 on Node 26.15.1:

- `setTimeout` for 30 days fires after 3 ms, with a warning only.
- `decide` picks the first of two matching warrants, also when it ends sooner.
- The result schema accepts more available than total bytes, and month 99.
- An exception in an `abort` listener becomes an uncaught exception, which ends
  the process.

## Decisions

Confirmed earlier; reasons in [design](../../design.md#decisions): locked answers
`locked`, `denied` has no reason, no idle lock, "no end" is written out, ports and
adapters connected in one place.

Proposed here and confirmed by the owner on 2026-12-28:

- **A plan runs once, and its id is what makes a retry safe.** The brief has a
  separate idempotency key. An agent that invents a new key on every retry defeats
  it. Here `jobs_run` takes only `plan_id`: calling it again returns the same job.
  To run something again, plan again.
- **No queue.** A job starts at once, or the answer is `busy`. A queue would hold
  work that was allowed under conditions that may have changed.
- **After a lock, a client can't read its earlier jobs,** also not in the next
  session. The operator still sees them.
- **A small journal now, the real audit log in phase 2.** The reason of a refusal
  has to go somewhere, and "not recorded, so not started" is easier to build in
  than to add. The first adapter keeps entries in memory.

## Shape

```
client side                     service                         broker
forClient('agent-01')  ──────>  sessions, plans, jobs  ──────>  checks the permit,
  operations, plan, run,          │        │                    calls the adapter,
  status, cancel                  │        └─ port: journal     checks the result
operator                          └─ port: runtime
  open, lock, view                   (time, ids, timers)
```

- `createService(…)` returns `operator` and `forClient(id)`, two separate objects.
  What the MCP server will be given is one client's object. It holds no way to
  lock, open or name another client.
- The service never sees an adapter; the broker never sees a session.

| Folder | May import | Holds |
| --- | --- | --- |
| `src/core/jobs/` | `src/kit` | job states and their transitions, the types of the client's side |
| `src/service/` | `src/core`, `src/kit`, `node:crypto` | sessions, plans, jobs, journal, the real runtime |
| `src/broker/` | `src/core`, `src/kit` | the gate in front of the adapters |
| `src/demo/` | all of the above | synthetic targets, and the one place that connects everything |

## Jobs

| State | Means | Next |
| --- | --- | --- |
| `running` | the broker was called | any of the others |
| `cancelling` | told to stop, not yet confirmed | `cancelled` |
| `succeeded` | has a checked `result` | |
| `failed` | has a `code`: `target_failed` or `timed_out` | |
| `cancelled` | by the client, by a lock, or because the permission ended | |

The first final state stays. A result that arrives after `cancelling` is dropped.

| Call | Answers besides `invalid` and `locked` |
| --- | --- |
| `operations` | what current warrants allow: operation, argument schema, targets, values |
| `plan(request)` | `planned` with `plan_id` and `expires_at`, or `denied` |
| `run(plan_id)` | the job, `denied`, `busy` or `not_found` |
| `status(job_id)`, `cancel(job_id)` | the job or `not_found` |

`run` decides again, because a plan grants nothing. An id that belongs to another
client or session, has expired or never existed is always `not_found`.

**Time.** A job stops at the earliest of its own limit, the end of its warrant and
the end of the session. The job limit is always there and short, so no timer is
ever set for a far end. The other checks compare times when they are needed. The
service's time never goes back, or a corrected clock would revive an ended session.

**Limits,** all arguments: time per job, running jobs, stored plans and stored
jobs per client, entries in the journal, waiting time for a cancelled adapter.

## Security

- **The attacker controls** every value and the order, timing and number of calls,
  and may know other clients' ids. The target controls what it answers and when.
- **Must never happen:** an adapter called without a fresh permit; one permit used
  twice; a result handed out after a lock, to another client or unchecked; an
  adapter's error text reaching a client; a lock that waits for a target or for
  the journal.
- **How:** the broker takes only a permit, once, before its end. The service
  changes its state before it waits for anything. A lock is effective when the
  call returns; only its cleanup report is awaited.

## Tasks

- [x] **1. Close the gaps in plan 1's code**
  - Files: `src/core/policy/decide.ts`, `src/core/operations/`, contract and fixture
    of `host.disk_usage`
  - Do: among matching warrants take the one that ends last; the permit carries the
    earliest end of warrant and session; an operation can compare a result with its
    arguments (same mount, available not above total, a real date)
  - Proof: table tests; new `results` cases in the fixture
- [x] **2. Contract for jobs**
  - Files: `contracts/v1/jobs.md`, `tests/fixtures/v1/jobs.json`, `src/core/jobs/`
  - Do: the calls, answers and states above. A fixture case is a list of steps;
    ids and times are matching rules, and a step can use an id from an earlier one.
    States change through one pure function.
  - Proof: every pair of state and event in a table test
- [x] **3. Broker**
  - Files: `src/broker/`, `layering` guard
  - Do: refuse anything that is not a permit, was used, is past its end or names an
    operation without an adapter. Turn every failure of an adapter, also a throw
    before its first `await`, into `target_failed`. Check the result.
  - Proof: a counting adapter: 0 calls for each refusal, 1 for a permit used twice;
    a synthetic secret in an adapter's error never appears in the outcome
- [x] **4. Sessions, plans and jobs**
  - Files: `src/service/`
  - Do: `createService` as described, with the ports for broker, journal and runtime
  - Proof: a fake runtime whose time the test moves, so nothing really waits. Each
    race in both orders: cancel and finish, lock and finish, time limit and finish,
    `run` twice at once. Lock with an adapter that never answers and with a journal
    that throws. A session that ends in 30 days and one that never ends.
- [x] **5. Demo**
  - Files: `src/demo/`
  - Do: `web-01` answers with fixed numbers, `slow-01` answers only when cancelled,
    `broken-01` fails with a raw error. `createDemo` connects everything and opens
    a session for one client.
  - Proof: the `jobs.json` cases, and locked, unauthorized target and unknown
    operation with 0 broker calls; the layering guard shows that nothing here can
    reach a network or start a process
- [x] **6. Try to break it:** remove each check in turn, as in plan 1, and record
  the result here
- [x] **Docs:** layers, jobs and the changes to the brief in `docs/design.md`
- [x] **Roadmap review:** pending plans and phases checked against what was learned

## Not in this plan

- Anything that starts from the command line, the MCP messages and the byte limit:
  plan 3
- Threat model, real clients: plan 4
- Unlocking by a person, storage, the lasting audit log, a second operator channel:
  phase 2. The demo opens its session itself and has no real target.
- Scripts and their snapshots inside a plan: phase 3
- Credentials: the broker has no port for them until phase 4 brings the first one

## Changes while building

All on 2026-12-28.

- **An answer `unavailable`** for a job that couldn't be recorded. Any existing
  answer would have been wrong: nothing was denied, and nothing had failed.
- **`busy` counts adapters that have not returned,** not jobs that say `running`.
  Otherwise a target that ignores being stopped could be asked again without limit.
- **`Operation` has `checkResult` instead of a result schema,** because the answer
  has to fit the arguments too. A new kit module, `time`, knows which dates exist.
- **A refusal carries the request for the journal,** or nothing if it was malformed.
- **An index of the documents** ([README](../../README.md)), generated from their
  frontmatter. The owner asked for it while this plan was being built.

**Result of task 6:** 86 changes, each removing or weakening one check, were tried
in scratch copies. The first run found nine that no test noticed, among them that
opening a session must stop the jobs of the one before; all are covered now. Three
stay unnoticed because they alter no result today: skipping the second decision in
`run` (a plan never outlives its warrant, and warrants don't change in a session),
stopping jobs that have already returned, and an order of two equal ends. The
second decision stays, because phase 2 may change warrants during a session.

## Review notes

- **Round 1.** Authority: with one service object, the MCP side would hold the lock
  and open functions; split into two objects. Replay: a permit could be used twice;
  the broker remembers used ones. Leaks: `busy` counts only the caller's own jobs,
  otherwise it would reveal others. Races: every change of state now comes before
  the first `await`.
- **Round 2.** Failure: a journal that fails must stop a start but not a lock. An
  adapter that never answers would keep a job in `cancelling`; after the waiting
  time it is `cancelled`, and the operator sees that cleanup was not confirmed.
  Unproven claims: timers and warrant choice were tried, both were wrong as assumed.
  Memory: plans and jobs are bounded per client, and only a client's own old
  entries make room for its new ones.
- **Round 3.** Contract: a retry after the plan's expiry must still find the job, so
  a used plan is kept as long as its job. Platform: a laptop that slept has late
  timers; the time is compared again when a result arrives. Scope: queue, notices
  and a port for credentials removed. Later phases: a permit can't leave its
  process, so once the broker runs in one of its own it needs a different proof;
  noted for phase 3. Nothing else found.
- **Verdict:** ready; the owner confirmed the four proposed decisions on 2026-12-28.
