# MCP server, contract v1

What an AI agent's client gets from `twarrant mcp`: with `--client <name>` through the
[service](service.md), with `--environment demo` from a demo of its own, which has made-up scripts and can't run any. Any
implementation must pass the cases in
[`tests/fixtures/v1/mcp.json`](../../tests/fixtures/v1/mcp.json)
([how they are matched](#fixture-format)) and those of the [jobs contract](jobs.md),
called as [tools](#tools) in each protocol version.

## Connection

[MCP](https://modelcontextprotocol.io/specification/2026-07-28) over stdio: each
line on stdin and stdout is one JSON-RPC message in UTF-8. Nothing else is ever
written to stdout. Answers come in any order; the `id` says which is which.

| Version | How a client uses it |
| --- | --- |
| 2026-07-28 | names the version and its capabilities in `params._meta` of every request |
| 2025-11-25, 2025-06-18 | sends `initialize` once, first. Asked for any other version, it answers 2025-11-25 |

A request that names no version before `initialize` is an error, except `ping`.
Who the client says it is changes nothing: a name grants nothing.

The process ends when stdin ends or its output can no longer be written. A demo of its
own is then locked, which stops all jobs, and the process waits for that. With a service,
the jobs go on to their own end. Either way it exits with code 0.
A client that leaves more than 8 MiB of answers unread counts as gone too. If the
last answers can't be written within a second, the process is killed, and its exit
status says nothing.

## Methods

| Method | 2026-07-28 | With `initialize` |
| --- | --- | --- |
| `server/discover` | yes | |
| `initialize`, `ping` | | yes |
| `tools/list` | yes, `ttlMs` 0, `cacheScope` `private` | yes |
| `tools/call` | yes | yes |
| `notifications/cancelled` | yes | yes |

In 2026-07-28 every result has `resultType: "complete"` and the server's name and
version in `_meta`. Unknown fields of a message and unknown notifications are ignored.

The `instructions` tell an agent how to work with the [tools](#tools), and what to type to learn [how to write a script](cli.md#commands). That command holds the path of
this program, unless it is installed. No other answer has a path.

## Tools

| Tool | Call of the [jobs contract](jobs.md#calls) | `annotations` |
| --- | --- | --- |
| `twarrant_scripts_list` | `scripts` | `readOnlyHint` |
| `twarrant_jobs_plan` | `plan` | `readOnlyHint` |
| `twarrant_jobs_run` | `run` | none: it starts whatever was planned, and that may change something |
| `twarrant_jobs_status` | `status` | `readOnlyHint` |
| `twarrant_jobs_cancel` | `cancel` | `readOnlyHint`, `destructiveHint` and `openWorldHint` are false |

- The list is always the same, also while the session is locked. There is no tool to
  open a session, unlock or approve.
- A tool's `arguments` are the input of the call; left out, it means `{}`. The answer is
  `structuredContent`, and the same JSON as text in `content`.
- `isError` is set when the answer is `invalid`. All other refusals are ordinary
  answers.
- **`twarrant_jobs_status` waits** while the job or group is `running`, `cancelling` or `waiting`, for at
  most about 45 seconds. The other tools answer at once.
- **Alternatives in an input**, such as `target` or `targets`, are not in its JSON Schema, because some clients refuse a tool with a choice there. The answer `invalid` explains them.
- **Cancelling a request** means that no answer comes. It never cancels a job.
- **Too many calls:** a client can make 50 calls at once and then 10 per second, and
  have 32 without an answer. A call beyond that does nothing and gets `isError` with
  a text and no `structuredContent`. A service counts the same for all processes of one
  client together, and then answers `unavailable` with `too_many`.
- **Without a service** the tools stay, answer `unavailable`, and work again as soon as
  it is there.

## Errors

| Code | When | `id` |
| ---: | --- | --- |
| -32700 | not UTF-8, or not JSON: also duplicate keys, broken Unicode, more than 32 levels | none |
| -32600 | over 256 KiB, a list of messages, an `id` that can't be used or belongs to a request in progress | none |
| -32600 | no `"jsonrpc": "2.0"`, no `method` | if it can be used |
| -32601 | unknown method, or one of the other version | yes |
| -32602 | no version, no capabilities, unknown tool, `params` or `arguments` that isn't an object | yes |
| -32022 | a version in `_meta` that isn't supported; `data` has `supported` and `requested` | yes |

An `id` is a whole number between -(2^53 - 1) and 2^53 - 1, or a text of at most 128
characters. It can be used again once it was answered or cancelled. Messages may be
reworded within v1; codes may not change.

## Fixture format

Each case is one connection to a new process, as a client that has done nothing yet. Each step of `exchange` sends one line
and waits for the messages in `receive`; at the end stdin closes, and nothing more may
have come.

- `send` is a message or, if it is a text, the line as it is.
- `receive` is compared as in the [jobs contract](jobs.md#fixture-format), with
  `{ "$rule": "any" }` for any value.
