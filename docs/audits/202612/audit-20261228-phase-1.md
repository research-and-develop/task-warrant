---
type: audit
title: Phase 1
status: resolved
created: 2026-12-28
updated: 2026-12-28
scope: [security, policy, service, mcp, tooling]
related: [threat-model, plan-20261228-real-clients-and-threat-model]
---

# Audit: Phase 1

**Code:** `master` at `e322f4b` · **Scope:** everything · **Checklist:** all sections
that apply; isolation of scripts, approvals and encryption don't exist yet
**Method:** two reviewers who had not written the code, each with one half: decisions,
sessions and jobs; input, protocol, process and supply chain. They got the code and the
threat model, not our opinion, and tried their ideas on copies.

## Summary

Nobody found a way to gain authority, to get a secret out, or to crash or hang the
server. The defects were around that: the operator was told less than the truth about
targets that don't stop, some limits started anew with each session, and one hole in our
own test runner could have hidden broken tests. It had not: with the hole closed, the
same tests passed.

All 19 findings are fixed. For 17 of them a test fails without the fix; the other two
were wrong words. Two have a second part that belongs to phase 2.

## Findings

### 1. The test runner passed when a whole block of tests broke (high, verified)

- **Where:** `scripts/test.ts`
- **What was wrong:** a `describe` block that failed before its tests didn't count.
- **How it went wrong:** a broken fixture made all its cases disappear, and the run was green.
- ✅ FIXED 2026-12-28: every failed block fails the run. Proof: `tests/unit/scripts/test-runner.test.ts`

### 2. A lock reported nothing unconfirmed while a target still ran (medium, verified)

- **Where:** `src/service/sessions.ts`
- **What was wrong:** a lock knew only the jobs of the session it closed itself. After a
  second lock, an ended session or a replaced one the report said 0.
- ✅ FIXED 2026-12-28: the jobs of all sessions are kept in `src/service/job-history.ts`.
  Proof: `sessions.test.ts`, "is in the report of every lock until it returns"

### 3. The limit on running jobs started anew with each session (medium, verified)

- **Where:** `src/service/client-work.ts`
- ✅ FIXED 2026-12-28: counted over all sessions. Proof: "keeps its place among the running ones"

### 4. A stuck job disappeared from the operator's view after enough others (medium, verified)

- **Where:** `src/service/sessions.ts`
- ✅ FIXED 2026-12-28: only jobs that have returned are forgotten. Proof: "stays in the view of the operator"

### 5. Setting the clock back made a session longer (medium, verified)

- **Where:** `src/service/steady-clock.ts`
- **What was wrong:** the time stood still until the clock had caught up.
- ✅ FIXED 2026-12-28: it goes on with the time that passes. Proof: "is not put off by a clock that is set back"

### 6. Guards missed what `process` can do (medium, verified)

- **Where:** `tests/guards/ambient-authority.test.ts`
- **What was wrong:** reading a file or the environment, or ending another process, needs
  no import and was not noticed.
- ✅ FIXED 2026-12-28: only two files may name `process`. Proof: the guard's samples

### 7. A job could start although recording it had led to a lock (low now, verified)

- **Where:** `src/service/client.ts`
- ✅ FIXED 2026-12-28: the permission is checked again after the journal. Proof: "a lock that comes while a job is being recorded"

### 8. `cancelled` sounded like a confirmed stop (low, verified)

- **Where:** `contracts/v1/jobs.md`, `src/mcp/tools.ts`
- ✅ FIXED 2026-12-28: the contract and the tool say that the target may still be at work.
  No test: these are words

### 9. The threat model promised a view the operator doesn't have yet (low, verified)

- **Where:** `docs/threat-model.md`
- ✅ FIXED 2026-12-28: marked as not yet, phase 2

### 10. A warrant of the wrong shape could cover more than it says (low now, verified)

- **Where:** `src/core/policy/decide.ts`
- **What was wrong:** a text instead of a list of targets matched parts of names.
- ✅ FIXED 2026-12-28: such a warrant allows nothing. Proof: `decide.test.ts`, "allows
  nothing when a list of a warrant is a text"
- **Placed in phase 2:** checking warrants strictly when a session opens, once they come
  from a file or a database

### 11. A journal that answers later would hide its failure (low now, verified)

- **Where:** `src/service/ports.ts`
- ✅ FIXED 2026-12-28: the compiler refuses it. Proof: "a journal that answers later is refused by the compiler"
- **Placed in phase 2:** the audit log has to write before it returns

### 12. No unit test noticed when a client's end no longer locked (low, verified)

- **Where:** `tests/unit/cli/mcp.test.ts`
- ✅ FIXED 2026-12-28: "a client that goes away: the session is locked, once"

### 13. The output guard missed other ways to write to stdout (low, verified)

- **Where:** `tests/guards/terminal-output.test.ts`
- ✅ FIXED 2026-12-28: the other write functions are refused. Proof: the guard's samples

### 14. A closed output pipe printed Node's own error with local paths (low, verified)

- **Where:** `src/cli/io.ts`
- ✅ FIXED 2026-12-28: that is no error any more. Proof: `tests/integration/cli.closed-pipe.test.ts`

### 15. No test noticed when the program's limits on calls were raised (low, verified)

- **Where:** `src/cli/serve-mcp.ts`
- ✅ FIXED 2026-12-28: exactly 50 and exactly 32. Proof: `tests/unit/cli/mcp.test.ts`, "the limits of the program"

### 16. The workflow guard let unreviewed code in (low, verified)

- **Where:** `tests/guards/workflows.test.ts`
- **What was wrong:** a container, a service or a command such as `npx` passed.
- ✅ FIXED 2026-12-28: it lists what may be there. Proof: the guard's samples

### 17. The guard for `.npmrc` missed a later line that undoes a rule (low, verified)

- **Where:** `tests/guards/toolchain.test.ts`
- ✅ FIXED 2026-12-28: the file is compared as a whole. Proof: the guard's samples

### 18. An error while the server was ending was swallowed (low, verified)

- **Where:** `src/cli/serve-mcp.ts`
- ✅ FIXED 2026-12-28: exit code 1 and the usual line. Proof: "an error nobody caught while it ends"

### 19. Three differences from the contracts (low, verified)

- **Where:** `src/cli/main.ts`, `src/mcp/protocol/messages.ts`
- **What was wrong:** an argument after `--help` and an option given twice were
  accepted, and a notification with bad `params` got an answer.
- ✅ FIXED 2026-12-28. Proof: new cases in `cli.json` and `mcp.json`

## Checked and sound

- Every refusal of the decision and the broker, plan and permit used once, other
  clients' ids, late results and timers: removing any of these checks breaks a test.
- Parsing at its limits, odd names such as `__proto__`, closed and strange inputs, a
  client that floods and never reads: memory stays bounded.
- No tool and no object of a client reaches the operator's side.

## Not checked

- How long an answer takes, as a way to learn something
- Reported by the reviewers as outside their reach: GitHub itself, and the packages'
  hashes against the registry. `npm ci` checks the hashes at every install
- What doesn't exist yet: sign-in, isolation, secrets, real targets
