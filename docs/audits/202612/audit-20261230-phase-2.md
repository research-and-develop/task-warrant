---
type: audit
title: Phase 2
status: open
created: 2026-12-30
updated: 2026-12-30
scope: [security, service, sign-in, page, audit, notices]
related: [threat-model, audit-20261228-phase-1, plan-20261230-notices, plan-20261229-sign-in-page]
---

# Audit: Phase 2

**Code:** `master` at `a068330` with the notices on top · **Scope:** everything that phase 2 added ·
**Checklist:** all sections that apply; isolation, approvals and real secrets don't exist yet
**Method:** three reviewers who had not written the code, each with a third: connection, service and log;
sign-in, page and terminal; notices. They got the code and the threat model, not our opinion,
and tried their ideas on copies. Each finding was checked again in the code.

## Summary

Nobody found a way to open a session or to change the sign-in without the password and a second
factor, nor for an agent to gain authority or to see what belongs to another. What was
wrong was mostly what the operator is told: a notice that wasn't shown, an end of a session that
was recorded hours late, and claims in the documents that were larger than the truth.

Everything is fixed but two limits, which are now written down;
for the first the owner decides whether it stays one.

## Findings

### 1. A page that a program opened can take over the sign-in, and we said that it can only unlock (medium, verified)

- **Where:** `docs/threat-model.md`, `contracts/v1/service.md`, `src/daemon/desk.ts`
- **What is wrong:** any program of the account can begin a sign-in on the page for a new password or a
  new second factor, and open that page. Whoever signs in there gives it that change, and can be
  locked out. The documents only spoke of an unlock.
- **Since:** the link that replaced the typed number, on the same day. Before, the number stopped it.
- ✅ FIXED 2026-12-30, the words: the documents say it, the page warns in red when the sign-in is for more than an
  unlock, and a notice tells of each change. Proof: `tests/integration/page.contract.test.ts`
- **Open, for the owner:** whether such a sign-in should ask for the two words to be typed. An
  unlock would stay as it is

### 2. A lock can be kept out by thousands of connections on Windows (medium, verified by the reviewer)

- **Where:** `src/local/listen.ts`, in front of all our limits
- **How it goes wrong:** a program without any key opens the pipe 4,800 times from 24 processes. The operator's
  own connection waits among them, and `twarrant lock` gives up after half a minute.
- **Not fixed:** the same program could end the service, so nothing is gained by hiding it in the simple mode.
  The threat model no longer claims otherwise, and `twarrant lock` says that Ctrl+C in the window of
  `twarrantd` locks too. To be looked at again with the protected mode of phase 4

### 3. `unlock` counted a notice that `twarrant notices` then didn't show (high, verified)

- **Where:** `src/cli/last-unlock.ts`, `src/notices/what.ts`
- ✅ FIXED 2026-12-30: it names the day to begin with, and what is important is never cut for something that isn't.
  Proof: "is cut where nothing important is"

### 4. Many refusals of one agent hid what was important about another (medium, verified)

- **Where:** `src/audit/news.ts`
- ✅ FIXED 2026-12-30: no limit over all agents together. Proof: "of one agent never hide those of another"

### 5. The end of a session was recorded when somebody asked next (low, verified)

- **Where:** `src/service/sessions.ts`
- **What was wrong:** nobody could work after the end, but the log named the wrong hour, a notice would have come
  as late, and a job that still ran was only stopped by its own time limit.
- ✅ FIXED 2026-12-30: a timer. Proof: "a session ends on time although nobody asks"

### 6. A changed log could stop an unlock (low, verified)

- **Where:** `src/audit/news.ts`: a time that no date can hold
- ✅ FIXED 2026-12-30. Proof: "nothing was written yet, or something else lies there"

### 7. Wrong attempts stayed in the file after a recovery code was used for a change (low, verified)

- **Where:** `src/sign-in/sign-in.ts`
- **What was wrong:** the next single wrong code could cause a long pause, and a restart told the old ones again.
- ✅ FIXED 2026-12-30. Proof: "a recovery code for a change ends the pause for good too"

### 8. "Not saved" although the new sign-in was in its place (low, by reading)

- **Where:** `src/local/sign-in-file.ts`, on Linux, when the disk fails right after the file was replaced
- ✅ FIXED 2026-12-30: from then on it counts as saved. No test: such a disk can't be made in one

### 9. A job was told as unconfirmed after it had been confirmed (low, verified)

- **Where:** `src/notices/watch.ts`
- ✅ FIXED 2026-12-30. Proof: "a target that confirms while its notice waits is no news"

### 10. Four smaller ones in the notices (low, verified)

- **Where:** `src/notices/watch.ts`, `src/cli/notice-text.ts`
- **What was wrong:** a clock set back and forth told a job twice; what waited was dropped when another log
  took the place; a second read could end the window; "lock" alone doesn't help against a changed sign-in.
- ✅ FIXED 2026-12-30. Proof: `tests/unit/notices/watch.test.ts`

### 11. JSON of a changed log could be broken (low, by reading)

- **Where:** `twarrant audit --json`, `twarrant notices --json`
- ✅ FIXED 2026-12-30: plain ASCII. Proof: "JSON stays JSON, whatever a changed log holds"

### 12. Paging back can miss entries of the same millisecond (low, verified)

- **Where:** `contracts/v1/audit.md`, `--before`
- ✅ FIXED 2026-12-30, the words: the contract says so

## Checked and sound

- The link of the page: its key, the ticket, a second page, a newer attempt, a lock and a timeout at each step.
- The rules for requests, both addresses of the port, also against another program that wants to share them.
- Every comparison of a passkey, codes used once, the pause over a restart, two changes at once.
- An agent's connection reaches five calls and no other; ids of others; limits over reconnects.
- A lock against every step of a sign-in, an unlock and the start of a job.
- The log while a service writes, is killed and starts again 596 times: no write failed, and no notice was false.

## Not checked

- Whether the opener of Windows hands the whole link to the browser: it opens the owner's own. The owner tries it
- Real password managers, and keys pressed in a real console
- The flood of finding 2 on Linux, and a disk that is full
- What doesn't exist yet: isolation, secrets, real targets
