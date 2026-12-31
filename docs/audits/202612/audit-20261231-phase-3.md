---
type: audit
title: Phase 3
status: resolved
created: 2026-12-31
updated: 2026-12-31
scope: [security, scripts, service, runner, policy, mcp]
related: [threat-model, audit-20261230-phase-2, plan-20261231-trust-a-script, plan-20261231-run-a-script, plan-20261231-agents-run-scripts]
---

# Audit: Phase 3

**Code:** `master` at `3b7e591` · **Scope:** trusted scripts, from the first line of a file to the answer that an agent gets ·
**Checklist:** all sections that apply; real secrets and targets don't exist yet
**Method:** three reviewers who had not written the code, each with a third: permission, service and connection;
running and hiding secrets; what the operator reads, trusts and opens. They got the code and the threat model, not our opinion.
Each finding was checked again in the code. Besides, 29 checks were taken out of a copy, one at a time: the tests noticed 28, and have one more now.

## Summary

Nobody found a way for an agent to run what isn't trusted or open, to open a session, or to see what belongs to
another. **The worst finding was about the reader:** a script could show a comment that was code. What else was wrong happened only at unusual
moments, or was a sentence that promised more than is true.

Everything is fixed but two limits, the third and the sixth finding, which are written down.

## Findings

### 1. A Python file could show a comment and run code (high, verified)

- **Where:** `src/core/scripts/script.ts`
- **What was wrong:** Python can be told in a comment to read a file in another encoding, and some of these turn a part of a comment into a
  line of code. That was refused only when the script itself was in Python, not for a Python file that a Bash script brings and starts.
- ✅ FIXED 2026-12-31: refused in every file, and those that hide code on every line, because Bash can hand Python a part of
  its own text. Proof: "has no other encoding, which Python would take from a comment"

### 2. A script that was stopped while it was being started could still act on Linux (medium, verified by the reviewer)

- **Where:** `src/runner/running.ts`, `src/runner/on-linux.ts`
- **How it went wrong:** a lock came while the guard was started. The script was started all the same and ended right after. On a busy computer
  it had written a file in 65 of 800 tries.
- ✅ FIXED 2026-12-31: looked at right before the start. Proof: "one that is stopped before never does anything", "nor does one that is
  stopped while its guard is started"

### 3. A script that changes something can meet what the run before left behind (medium, verified)

- **Where:** `src/service/client.ts`
- **What is wrong:** one runs at a time on a target. But one that came back and may have left something running holds no place, so the next can start.
- **Left on purpose,** as the plan says: otherwise one such script would block its target until the service is started again. The contract
  says so now, and the tools tell an agent to ask the user before it runs that script again

### 4. The summary above the question could push the script out of sight (medium, verified)

- **Where:** `src/cli/commands/trust.ts`
- **What was wrong:** it stopped after every 400 lines, but one line of the summary can fill dozens of rows. With very long choices a thousand of them went by after the last line of code.
- ✅ FIXED 2026-12-31: rows count as the terminal shows them. Proof: "a summary that is very long stops on the way too"

### 5. A folder with a very long path could end the service on Windows (medium, verified by the reviewer)

- **Where:** `src/runner/running.ts`, `src/runner/run-folder.ts`
- ✅ FIXED 2026-12-31: refused, and an error of that kind is caught. Proof: "a folder with a path that is too long is refused"

### 6. On Windows no script runs in a folder with letters that are foreign to its language (low, verified)

- **Where:** `src/runner/on-windows.ts`
- **What is wrong:** the compiler that comes with Windows can't write there. A user name in the language of that Windows works.
- **Not fixed:** it would have to work in a folder that every account can write to, and what it makes there is loaded into the program that holds the
  secrets. `twarrant try` names the reason now. To be looked at again in phase 6

### 7. On Linux a ":" in the path of the data folder switched our `ssh` off (low, verified by the reviewer)

- **Where:** `src/runner/run-script.ts`. Then the operator's keys were found
- ✅ FIXED 2026-12-31: refused. Proof: "a folder with a \":\" is refused"

### 8. A plan could start another version than the one it was made for (low, verified)

- **Where:** `src/service/client.ts`: a copy that couldn't be read for a moment, just when a new version was trusted
- ✅ FIXED 2026-12-31. Proof: "that could not be read for a moment does not slip in"

### 9. A long explanation reached the agent as "the service is not running" (low, verified)

- **Where:** `src/link/agent-answers.ts`, for a wrong value of an argument with many long words
- ✅ FIXED 2026-12-31. Proof: "brings the longest explanation of what is wrong"

### 10. A short secret in Base64 was not hidden (low, verified)

- **Where:** `src/kit/hide/`
- ✅ FIXED 2026-12-31 for a secret that stands there alone. Inside something longer up to 7 letters can stay, and the contract says
  so. Proof: "in Base64 alone, whole, however short it is"

### 11. Seven smaller ones (low, verified)

- **What was wrong:** a script in another encoding was not seen in a folder; a damaged list was only told without a folder; the same script named twice was
  refused; letters of some languages counted as too narrow; the guide led to a comment in the wrong place; `twarrant status` could
  forget a job that may still run; a script could take away the sign that it had begun.
- ✅ FIXED 2026-12-31, each with a test, except the guide

### 12. Sentences that promised too much (low, verified)

- **What was wrong:** that no argument can be an address, although a word of `one-of` can; that the `ssh` of Windows doesn't find the operator's
  keys; that the offer names every script that changes something, and not only twenty; that every refused call is counted; when standard output is empty.
- ✅ FIXED 2026-12-31, the words

## Checked and sound

- The order of the decision, what a refusal tells, and that `--read-only` and `--only` hold for every later version.
- A lock, an end and a new version against every step from the plan to the start.
- Plans and jobs of one agent against another; the places for jobs; the largest list and the largest output.
- What the reader is shown against what is kept: the differences, new and gone files, line ends, invisible characters.
- Stops at any moment on Windows, also while the helper is made. Links that a script plants for the cleaning up afterwards.
- The environment of a script. Text made to slow down the hiding of secrets: half a second at most.

## Not checked

- A computer that forbids PowerShell to load code, and macOS
- Two services with one folder in different containers
- What doesn't exist yet: real secrets, real targets, the protected mode
