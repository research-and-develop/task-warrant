---
name: wiki-audit
description: >-
  Scope, run and record a rigorous audit of the code into docs/audits/. Use
  whenever the user wants code reviewed for security holes, authority, race,
  isolation, protocol or logic flaws: "audit X", "is this safe", "review the
  policy / session / broker code", "check before we ship", "security review".
  Writes a report with ranked findings and tracks them until closed. Trigger
  even without the word "skill".
---

# Audit the code

Rules for files and status: [`docs/wiki-conventions.md`](../../../docs/wiki-conventions.md).
What to look for: [`checklist.md`](checklist.md).

## Stance

Assume something is wrong until you have shown it is not. Follow each path from
the untrusted input to the effect, across files. For races, write out the order
of events. If you can't verify something, say so and say what you would need.
Never invent file contents or line numbers.

## Steps

1. **Scope.** Agree with the user on the area (a folder, a feature, a diff, all)
   and pick the checklist sections. Note the branch and commit.
2. **Sweep.** Go through the sections one by one. For a wide scope, one agent per
   section works well; give it the code and the section, not your suspicions.
3. **Verify.** Open the cited lines of every critical and high finding again
   yourself, and reproduce it with a test where possible. Drop what does not
   hold. Mark the rest `verified` or `reported`.
4. **Report.** Copy [`template.md`](template.md) to
   `docs/audits/YYYYMM/audit-YYYYMMDD-<slug>.md`, worst finding first. Say what
   you checked and found sound, and what you could not check.
5. **Track.** Close a finding in place: `✅ FIXED YYYY-MM-DD: what changed`, with
   the test that proves it. When all are closed, set `status: resolved`.

Experiments use synthetic data only: no live targets, no real credentials.
Commit only when asked.
