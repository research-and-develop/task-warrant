# Audit checklist

Pick the sections that match the scope. For each, report findings or "checked,
nothing found". Parts of the system that don't exist yet are skipped, not
assumed. The [brief](../../../docs/project-brief.md) has the full requirements.

## 1. Authority

- Everything is denied unless every condition is met; unknown, missing and
  malformed values deny.
- Authority comes from the service's own records, never from a name, id, field
  or manifest the client sends.
- A grant is checked again at the moment of use, not only when a job is planned.
- Nothing on the agent's side can unlock, approve, extend a session or change policy.
- Expiry uses the service's clock. Agent activity never extends a session.

## 2. Identity and replay

- Job ids, plans, approvals and idempotency keys are bound to one client and
  environment. Used by another, they behave like ones that don't exist.
- One-time things are consumed atomically. The same idempotency key with
  different arguments is refused.

## 3. Untrusted input

- Each boundary parses strictly: size and depth limits before parsing, no
  duplicate keys, no unknown fields, exact types and ranges.
- Paths, targets and operations are looked up in an allowlist, never assembled
  into a command, query or URL.
- Results from a target are untrusted too: checked, size-limited, escaped.

## 4. Secrets and leaks

- Secrets never reach arguments, environment, logs, errors, results or the
  database.
- Errors carry a code and a safe message. Look for `cause`, stack traces, paths
  and echoed input.
- "Not yours" and "does not exist" are indistinguishable, in text and in effect.

## 5. Sessions, races and cleanup

- Locking stops new work first, then ends running work, and reports cleanup
  that failed.
- Write out: lock against dispatch, cancel against completion, two equal
  requests at once, expiry in the middle of a job.
- After a crash or restart everything is locked.

## 6. Isolation

- What can the process reach: files, network, environment, other processes?
  Test it by trying.
- A child process or a folder boundary is not isolation.

## 7. Approvals and bundles

- What runs is the stored snapshot that was approved, never a path read again.
- Every change to content, time, helper, runtime, arguments, target or policy
  ends the approval.
- Links, special files and ambiguous names are refused.

## 8. Transport and encryption

- The negotiated protocol, group and cipher are checked on every connection,
  also after a reconnect. There is no silent fallback.
- No home-made cryptography. Claims match what was measured.

## 9. Protocol and terminal

- stdout carries only protocol messages while an MCP server runs.
- Untrusted text can't move the cursor, reorder or hide what an operator approves.
- The contract, its fixtures and the behaviour agree.

## 10. Supply chain

- The installed and packed files are exactly the reviewed ones, without install
  scripts.

## 11. Tests and guards

- Each refusal above has a test that fails if the check is removed. Try removing it.
- Guards still catch what they claim. Try to get past them.
