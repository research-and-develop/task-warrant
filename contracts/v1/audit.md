# The audit log, contract v1

What agents did and what they were refused, kept by the [service](service.md) in the
folder `audit` of its data folder. Any implementation must pass the `audit` cases of
[`tests/fixtures/v1/cli.json`](../../tests/fixtures/v1/cli.json) and
[`tests/integration/audit.contract.test.ts`](../../tests/integration/audit.contract.test.ts).
The files in the folder are not part of the contract; what `--json` prints is.

## What is kept

- **Every job, before it starts.** One that can't be recorded doesn't start, and its
  client gets [`not_recorded`](jobs.md#a-service-that-cant-be-reached).
- **Every refusal, counted:** per client, hour, call, reason, script and target. After 100
  different ones with a script and a target, new ones of that client in that hour are
  counted without these two. Calls beyond the [pace](mcp.md#tools) are turned away without a look and not counted. After a power cut, the last moments can be missing.
- **When the service** started and stopped, and when a session opened and closed, for whom and
  with which factor. A lock never waits until it is recorded.
- **Every change of the sign-in, the [trusted scripts](scripts.md), the [servers](service.md#servers) and their secrets, before it is done,** and wrong attempts, counted per hour.
- **How much is missing:** entries that couldn't be written are counted per hour.
- **Never** arguments, addresses, what a script printed, passwords, codes, other secrets or the text of an error.

**For how long.** Refusals and events for at least 90 days on which something was recorded.
Jobs longer: up to 1,000,000 per client, of which the oldest goes when a new one needs its
place and it is at least 90 such days old. If it isn't, that client starts no more jobs,
and `twarrant status` says so once it has tried.

**Beginning a new log:** stop the service and move the folder `audit`, always whole, into
another folder. `twarrant audit --data <that folder>` reads it there. A service doesn't
start with a log that is damaged, of a later version or not a log at all. It brings one of an
earlier version to its own; `twarrant audit` reads both.

## Reading it

`twarrant audit [job or plan] [options]` needs no service and no sign-in. Every program that
runs under the same account can read the log, and change it.

| Option | Shows |
| --- | --- |
| none | the newest 50 entries, the newest at the end |
| `<job or plan>` | the job with this id, or those started from this plan: one for each server where it has begun. A group has the id of its plan. No other choice goes with it |
| `--client <name>` | jobs and refusals of this client |
| `--unconfirmed` | jobs of which something may still run, those that run now included |
| `--since <time>`, `--before <time>` | from this moment on; before that one. A day such as `2026-12-29`, or a time as it is printed. For a job its start counts, for a refusal when it was counted last: the time that is printed first. So the oldest time printed, given to `--before`, shows what came before, but not what happened in the same millisecond |
| `--last <n>` | up to so many, 1 to 1,000 |
| `--json` | one JSON object per line |
| `--data <folder>` | the log in another data folder |

- The order is the one in which entries were written, whatever the clock said. A refusal
  stands where it was counted last.
- **No such job or plan:** exit code 1. No job was started from that plan **so far**. That is
  final once the plan has expired, or after a lock or a restart.
- Nothing recorded, or no log: exit code 0, and `nothing recorded`, or no line with `--json`.
- A log that is damaged, of another version, without its main file, or used by another program for more than five
  seconds: exit code 1, each with a message of its own.

## Lines

Times are UTC, as `2026-12-29T09:00:00.000Z`. Every field is always there. New values of
`event` and `reason` may come, and new fields.

| `kind` | Fields |
| --- | --- |
| `job` | `job_id`, `plan_id`, `client`, `environment`, `script`, `checksum`, `target`, `warrant`, `started`, `ended`, `status`, `problem`, `exit_code`, `returned` |
| `refusal` | `client`, `call`, `reason`, `script`, `target`, `count`, `first`, `last` |
| `event` | `at`, `event`, and what is listed below |

- **`status`** is `succeeded`, `failed`, `cancelled` or `no_end_recorded`. The last means that the
  job runs, or that its service was killed: it may have ended well, nobody knows.
- **`ended`** is null without an end. **`problem`** is null or a [`code`](jobs.md#job) such as `timed_out`.
- **`checksum`** is that of the version that ran, whole. `twarrant scripts --json` has those that are trusted now.
- **`exit_code`** is that of the script, or null as in the [contract for jobs](jobs.md#job).
- **`returned`** is when nothing of the job ran any more, or when it was clear that it never
  began. Null: something may still run.
- **`environment`** is `main`, that of the service, or `demo` in entries from before there were servers.
- **From before there were scripts:** `script` holds the name of an operation, and `checksum` and `exit_code` are null.
- **`call`** is `scripts`, `plan`, `run`, `status` or `cancel`. **`reason`** is
  `malformed_request`, `malformed_arguments`, `session_not_open`, `script_not_covered`,
  `script_not_trusted`, `change_not_covered`, `target_not_covered`, `outdated`, `not_found`, `busy` or
  `log_full`.
- **`script`** and **`target`** of a refusal are null when there were none, or too many.

| `event` | Besides |
| --- | --- |
| `service_started`, `service_stopped` | nothing. A start without a stop before it: the service was killed |
| `session_opened` | `until`, a time or `never`; `warrants`, a list of their ids; `agents`, a list of names; `factor`: `code`, `recovery_code`, `passkey` or `none`. The last two are null in a log from before there was a sign-in |
| `session_closed` | `why`: `locked` or `ended` |
| `entries_lost` | `count` |
| `sign_in_changed` | `what`: `set_up`, `password`, `second_factor_new`, `second_factor_off`, `passkey_added`, `passkey_removed`, `app_removed`, or `not_saved` when the change before it was not kept after all |
| `scripts_changed` | `what`: `trusted`, `untrusted`, or `not_saved` when the change before it was not kept after all; `scripts`, a list of `name` and `checksum` |
| `servers_changed` | `what`: `added`, `changed`, `removed`, `secret_set`, `secret_end`, `secret_removed`, or `not_saved` when the change before it was not kept after all; `servers`, a list of names; `secret`, its name, or null when it is about the server itself |
| `backup_changed` | `what`: `on`, `off`, `restored`, or `not_saved` when the change before it was not kept after all |
| `secret_ending` | `secret`, `servers`, a list of names, `ends`, a day, and `days`, how many were left then. 0 is the last day, and below it has ended. Only in a session that stays open |
| `sign_in_failed` | `reason`: `wrong_password`, or `wrong_code` or `wrong_passkey`, each with the right password; `count`, `first`. `at` is the last one |
