---
type: plan
title: MCP server
status: complete
created: 2026-12-28
updated: 2026-12-28
scope: [mcp, protocol, cli]
related: [roadmap, design, plan-20261228-service-and-fake-broker]
---

# Plan: MCP server

**Goal:** `twarrant mcp --environment demo` is an MCP server over stdio. A client of
either protocol generation lists five tools and gets a disk report from a synthetic
target.
**Roadmap:** phase 1, plan 3

## Starting point

`createDemo` (`src/demo/index.ts`) returns one client's object, the operator's side
and the journal, in-process only. `parseJson` (`src/kit/json/`) and the input schemas
(`src/core/jobs/client-side.ts`) are ready. A command can neither read options nor
stdin: `CliCommand.run` gets only `CliIo`, which escapes text and would break JSON.

Read in the [specification](https://modelcontextprotocol.io/specification/2026-07-28)
and recorded from Claude Code 2.1.358 with a throwaway server on 2026-12-28:

- Revision 2026-07-28 has no handshake: every request carries its version and the
  client's capabilities in `params._meta`. The older one starts with `initialize`.
- Claude Code asks `server/discover` first and, on an error, falls back to
  `initialize` with 2025-11-25. It then uses request id `0`.
- It adds fields of its own to `_meta`, such as `progressToken` and
  `claudecode/toolUseId`. Refusing unknown fields there would shut it out.
- It passes its environment on, a session token included.
- It closes stdin about half a second after its last answer.

Tried the same day with a client that keeps the pipe open and doesn't read, on
Windows (Node 26.15.1) and, where it says Linux, in WSL (Node 24.16.0):

| Way to write | Result |
| --- | --- |
| `process.stdout.write` | Windows: the whole process freezes. No timer fires and the end of stdin goes unnoticed, so no time limit and no lock would work |
| a file stream on descriptor 1 | Windows: works. Linux: loses answers and fails when the client's pipe is non-blocking |
| `fs.write`, one at a time, again after `EAGAIN` | works on both: 20,000 of 20,000 lines from a slow reader, and timers and the end of stdin still work while a write is stuck |

While a write is stuck, `process.exit` hangs too. Only killing its own process ends it.

## Decisions

Confirmed earlier: tool names with the prefix `twarrant_`; what a client's name says
is never authority; `src/mcp` may import neither service nor broker.

Confirmed by the owner on 2026-12-28:

- **Both generations,** 2026-07-28 and 2025-11-25 with 2025-06-18. Without the older
  two many clients would not work yet.
- **The command moves here from plan 4.** Without it nothing could be tested from
  outside. Plan 4 keeps the real clients and the threat model.
- **`twarrant_jobs_status` waits up to ten seconds** for a job to finish, instead of
  answering `running` at once. Otherwise an agent asks again and again, and every
  question costs it tokens.
- **A limit on the pace of tool calls:** 50 at once, then 10 per second. The
  specification demands one, and it slows a client that floods the journal.

## Shape

```
stdin ─> lines ─> parseJson ─> protocol ─> five tools ─> client's object ─> service
         256 KiB   strict       either       their input is checked by the service
stdout <─ one JSON message per line <──┘     generation
```

| Folder | May import | Holds |
| --- | --- | --- |
| `src/mcp/protocol/` | `src/kit` | the MCP server for any tools: lines, messages, both generations. Knows nothing about TaskWarrant, so another project can take it together with `src/kit` |
| `src/mcp/` | `src/core`, `src/kit`, `src/mcp/protocol` | the five tools |
| `src/cli/` | also `src/mcp`, `src/demo` | the command that connects them, and the raw byte streams |

`layering` sees only two levels of folders today. It learns to match the longest
entry, so that `src/mcp/protocol` has its own. The protocol gets its input and a
`send` function as arguments and never names stdin or stdout.

## Protocol

What `contracts/v1/mcp.md` has to settle. Message cases in the fixtures are copied
from the specification and the recording, not from what our code prints.

- **Outside strict, inside strict, between them lenient.** A line must be strict
  JSON, at most 32 levels deep. In the message itself unknown fields are ignored, as
  the specification expects. The arguments of a tool are refused if they hold
  anything unknown. Methods and tools are looked up by exact text in a `Map`.
- **Generation per request.** A version in `_meta` means the new one, an earlier
  `initialize` the old one, neither is `-32602`. `ping` without a version is always
  answered.
- **New:** `server/discover` with `supportedVersions`, `capabilities`, `serverInfo`;
  `resultType` on every result; `ttlMs` 0 and `cacheScope` `private` on
  `server/discover` and `tools/list`. Missing `clientCapabilities` is `-32602`, an
  unknown version `-32022` with the supported ones.
- **Old:** `initialize` answers with the version asked for if we have it, otherwise
  with 2025-11-25.
- **Ids:** a whole number that JSON keeps exact, or a text of at most 128 characters.
  Uniqueness is checked only among requests in progress. Used again later, an id
  can't be reached by an answer that was cancelled before.
- **Errors:** what can't be read is `-32700`; too long, a list of messages, a bad id
  or one in progress is `-32600`. All of these come without `id`, because the
  specification has no `null` there. An unknown method is `-32601`; an unknown tool,
  or `arguments` that isn't an object, `-32602`. No `arguments` means `{}`.
- **Answers.** The tool's answer is `structuredContent`, and the same JSON as text.
  `isError` is set for `invalid`, which the agent can correct. `denied`, `locked`,
  `busy` and `not_found` are ordinary answers.
- **Too many calls:** faster than the pace, or more than 32 in progress. Fixed text
  with `isError` and no `structuredContent`. Only `tools/call` counts.
- **Waiting in `status`:** while the job is `running` or `cancelling`, the tool asks
  the client's object again every 100 ms. This doesn't count against the pace. A
  lock, a cancelled request and the end of input end the waiting.
- **Cancelling a request** stops waiting for the answer and nothing else. It never
  cancels a job, because the client may only have lost patience. A plan that is run
  again returns its job. A cancelled request gets no answer.
- **The list of tools is always the same,** also when locked, so it tells nothing.

## Security

- **The attacker controls** every byte on stdin, the pace, when it stops reading,
  and what the client says about itself.
- **Must never happen:** anything but MCP messages on stdout; text of an exception,
  a path or an environment variable in an answer or on stderr; memory that grows
  without limit; a time limit or a lock that a client can hold up; a job that
  outlives its client in the demo.
- **Reading never pauses,** so the end of input and a cancellation are always seen.
  A client that leaves more than 8 MiB of answers unread counts as gone.
- **The end:** when stdin ends, stdout fails or the client counts as gone, the
  command locks, waits for the cleanup and gives the last answers one second. Then
  it exits, and if a write is stuck, it kills itself.
- **Anything unexpected,** a rejected promise included, goes to one handler: a line
  with `INTERNAL` on stderr, without the error's text, then the same end with exit
  code 1.

## Tasks

- [x] **1. Bytes and lines**
  - Files: `src/mcp/protocol/lines.ts`, `src/cli/stdio.ts`,
    `tests/guards/layering.test.ts`
  - Do: bytes in, whole lines out, split at LF only. A line over the limit is dropped
    to its end and reported once; a last line without LF is dropped. Broken UTF-8 is
    refused. The writer from the table above. Nested layers in the guard, with bad
    samples.
  - Proof: a message cut at every byte position; characters of several bytes; U+2028;
    a line of 100 MiB with bounded memory; as a process, a client that never reads: a
    timer still fires and the process ends by itself
- [x] **2. Protocol**
  - Files: `src/mcp/protocol/`, `contracts/v1/mcp.md`, `tests/fixtures/v1/mcp.json`
  - Do: `server/discover`, `initialize`, `ping`, `tools/list`, `tools/call`,
    cancellation, errors as above
  - Proof: fixture cases of messages in and out for both generations; the messages
    recorded from Claude Code; ids `0`, `""`, `null`, 2^53 + 1, one in progress and
    one used before; a method that is an object; a tool called `__proto__`
- [x] **3. Tools**
  - Files: `src/mcp/tools.ts`
  - Do: five tools over `ClientSide`, with descriptions that say when to use which
    and what each status means; waiting in `status`; both limits. The tools await
    every answer, so that phase 2 can put a connection in between.
  - Proof: with a fake clock that also drives the service; each end of the waiting;
    a locked session; 33 calls in progress
- [x] **4. Command**
  - Files: `src/cli/command.ts`, `src/cli/commands/mcp.ts`, `contracts/v1/cli.md`
  - Do: a command receives its options and the byte streams. `--environment` is
    required and must be `demo`. The end as described above. The contract says how
    this command differs: it runs until its client goes, and stdout may hold messages
    when it fails.
  - Proof: started as a process: `jobs.json` for both generations; every line on
    stdout is a message; a client that closes either pipe gets exit code 0; nothing
    is left running; the same under Node's permission model without network, writing
    or child processes; a made-up secret in the environment appears nowhere
- [x] **5. Try to break it:** remove each check in turn, as before, and send random
  bytes and random valid messages to the process, on Windows and in WSL
- [x] **Docs:** contract, layers and protocol in `docs/design.md`, how to try it in
  `README.md`
- [x] **Roadmap review:** pending plans and phases checked against what was learned

## Not in this plan

- Checks with Claude Code and Codex as they are used, and the threat model: plan 4
- The service in a process of its own, and who the client is: phase 2. There, a
  client that goes away must not lock the session of others; only the demo does that.
- A locked demo to try from outside: in-process tests cover it, and phase 2 brings
  the real `lock`
- Resources, prompts, notifications about changes, HTTP: nobody needs them yet

## Changes while building

- 2026-12-28: the pace and the limit on calls in progress are in `src/mcp/protocol/`
  and not in the tools: the specification asks for them from any server.
- 2026-12-28: serving a client is `src/cli/serve-mcp.ts`, apart from the command, so
  that a test can give it a service that fails.
- 2026-12-28: calls that arrive in one piece count as in progress together, so a
  client that sends more than 32 at once meets that limit before the pace.
- 2026-12-28: each result of 2026-07-28 carries the server's name in `_meta`, as the
  specification recommends.
- 2026-12-28: `tests/lib/` is new. The same cases run in-process and against the
  executable.
- Task 5: 94 checks removed one by one, each noticed by a test; the first round found
  12 gaps. 96,000 random and damaged messages, half on Windows and half in WSL: no
  crash, no line that isn't a message, no leak. The same again on the final build.
- In WSL the process tests ran with Node 24.16.0 through a small entry file without our
  check for Node 26. The test under Node's permission model and the one with an error
  nobody caught ran on Windows only.
- One run with Claude Code 2.1.358 on Windows: it listed, planned, ran and read a job by
  itself, reported the failure of `broken-01`, and explained the refusal of a target that
  isn't allowed. The thorough check with real clients is plan 4.

## Review notes

- **Round 1, all angles:** the command moved here; the limit on the pace; an ended
  input locks only the demo.
- **Round 2, claims tried out:** `process.stdout` freezes on Windows, `process.exit`
  hangs behind a stuck write, a file stream fails on a non-blocking pipe. The writer
  and the way to end come from this.
- **Round 3, a reviewer that had not written the plan:** 15 findings, all taken up,
  one differently: an error without an id leaves `id` out instead of sending `null`.
  The main ones besides round 2: the guard can't see nested folders, the waiting had
  no way to learn anything, the wire format and the limits were not written down.
  The second environment `demo-locked` was cut.
- **Not tried:** Node 26 on Linux. Task 5 runs there with the version WSL has, the
  container with Node 26 comes with the Linux checks.

**Ready.** The owner confirmed the four decisions on 2026-12-28.
