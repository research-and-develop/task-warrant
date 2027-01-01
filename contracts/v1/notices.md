# Notices, contract v1

What the operator should hear of without reading the [audit log](audit.md). Any
implementation must pass the `notices` cases of
[`tests/fixtures/v1/cli.json`](../../tests/fixtures/v1/cli.json) and
[`tests/integration/notices.contract.test.ts`](../../tests/integration/notices.contract.test.ts).

`twarrant notices [options]` reads the log by itself. It needs no service and no sign-in, and
nothing in it can hold up the service. A notice that nobody saw is still in the log.

| Option | Does |
| --- | --- |
| none | shows the newest 20 of the last seven days, the newest at the end, and ends |
| `--follow` | then stays open, and tells new ones within a few seconds. Ctrl+C stops it |
| `--last <n>` | up to so many, 1 to 1,000. What is important is never left out for something that isn't |
| `--since <time>` | from this moment on, as with `twarrant audit` |
| `--json` | one JSON object per line and nothing else |
| `--data <folder>` | the log in another data folder |

- **For a person** a line begins with the time of this computer, and `!` marks what is
  important. With `--follow` that also rings the bell of the terminal, at most once a minute,
  and never with `--json` or without a terminal.
- **What comes often is summed up.** A list has one line for each agent or reason, and one line
  for the refusals of all but five agents. With `--follow` the same comes again after ten minutes at the
  earliest, with a new count, and at most 20 agents in ten minutes get a line for their refusals.
- **No log, or nothing in it:** exit code 0, and `nothing to tell`, or no line with `--json`.
  `--follow` waits for one. A log that can't be read at the start: exit code 1.
- **Nobody reads the output any more:** `--follow` ends with 0 at the next notice.

## Lines

Times are UTC, as in the audit log. Every line has `at`, `important` and `kind`. New kinds and new
fields may come.

| `kind` | Important | Besides |
| --- | --- | --- |
| `session_opened` | no | `until`, a time or `never`; `agents` and `factor` as in the log, or null |
| `session_closed` | no | `why`: `locked` or `ended` |
| `sign_in_changed` | yes | `what`, as in the log |
| `scripts_changed` | yes | `what`, as in the log; `scripts`, their names |
| `servers_changed` | yes | `what`, `servers` and `secret`, as in the log |
| `backup_changed` | yes | `what`, as in the log |
| `secret_ending` | yes | `secret`, `servers`, `ends` and `days`, as in the log |
| `sign_in_failed` | with the right password | `reason`, `count`, `first` |
| `service_killed` | yes | nothing. `at` is when it started again |
| `entries_lost` | yes | `count`, `first` |
| `log_full` | yes | `client`, which gets no more jobs; `count`, `first` |
| `refused` | no | `client`, `reasons`, a list; `count`, `first` |
| `refused_by_many` | no | `clients`, how many; `count`, `first` |
| `unconfirmed` | yes | `client`; `count`, `first`: jobs that ended at least a minute ago, and whose targets have not confirmed that they stopped |
| `log_missing`, `log_unreadable`, `log_replaced` | yes | nothing. Only with `--follow`: the log is gone, can't be read, or is another one than before |

`at` is the last one of those that are counted, and `first` the first one. A `count` can begin
before the last notice about the same: it counts whole hours.
