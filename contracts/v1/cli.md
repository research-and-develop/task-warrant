# `twarrant` command line, contract v1

Public behaviour of the `twarrant` executable. Any implementation must pass the
cases in [`tests/fixtures/v1/cli.json`](../../tests/fixtures/v1/cli.json)
([how they are matched](#fixture-format)).

## Commands

| Command | Result on stdout |
| --- | --- |
| `twarrant --help`, `-h`, `help` | what TaskWarrant is, the usage line and one line per command |
| `twarrant help scripts` | how to write a [script](scripts.md), for an agent that knows nothing of TaskWarrant: one page of plain text |
| `twarrant help servers` | how an agent gets to know a server and looks after it with the [scripts that come along](scripts.md#the-library), with the command to trust them |
| `twarrant version` | the version and nothing else, on one line |
| `twarrant mcp --client <name>` | an [MCP server](mcp.md) for one client, until that client goes, connected with the [service](service.md) |
| `twarrant mcp --environment demo` | the same without a service, for trying it: a demo in its own process |
| `twarrant setup` | after some questions, the [sign-in](service.md#the-sign-in) of the operator |
| `twarrant unlock [agent...]` | after some questions, for whom the [service](service.md#unlocking) is open, and until when |
| `twarrant status` | whether the [service](service.md) is open, and how much is going on |
| `twarrant lock` | `locked`, once it is |
| `twarrant notices` | what the operator should know of, from the audit log: [notices](notices.md) |
| `twarrant audit` | what agents did and were refused, from the [audit log](audit.md) |
| `twarrant servers` | the [servers](service.md#servers) and the names of their secrets, while unlocked |
| `twarrant servers add`, `change`, `check`, `remove` | after some questions, how that [server](service.md#servers) stands |
| `twarrant secrets set <NAME> <server>...`, `ends`, `remove` | after some questions, that the [secret](service.md#secrets) is set or gone |
| `twarrant backup`, `on <folder>`, `off`, `check [file]` | how the [backup](service.md#backup) of the servers stands |
| `twarrant restore <file or folder>` | after some questions, that the servers and secrets are [back](service.md#backup) |
| `twarrant scripts [file or folder]` | which [scripts](scripts.md#checking) are trusted, or how those in a folder stand |
| `twarrant trust <file or folder>...`, `untrust <script>...` | after some questions, which [scripts](scripts.md#trusting) are trusted now, or no longer |
| `twarrant try <script> [<argument>=<value>...]` | what a trusted script [prints](scripts.md#running), with made-up secrets |
| `twarrant password`, `second-factor new`, `off`, `add <name>`, `remove <name>` | after some questions, that the [sign-in](service.md#the-sign-in) was changed |
| `twarrant second-factor` | after some questions, which [factors](service.md#the-second-factor) there are |
| `twarrant clients add <name>`, `remove <name>`, `list` | which agents have a [key](service.md#agents) |
| `twarrant <command> --help`, `-h` | the usage of that command; the command does not run |

All of these work offline and without configuration. `status`, `lock` and all that ask
questions need a running service. `--data <folder>`, for all that use a service, names its folder by a full path;
left out, it is `.taskwarrant` in the user's home.

## Exit codes

| Code | Meaning |
| ---: | --- |
| 0 | done |
| 1 | the command was understood and failed |
| 2 | the command line is wrong (no command, unknown command, unknown option, an option given twice, missing or unknown value, unexpected argument); nothing was done |

## Output

- Results go to stdout, problems to stderr. On exit codes 1 and 2 stdout is empty,
  except that `mcp` may have answered before it failed with 1, `scripts` shows also those that are wrong, and `try` passes on what the script
  printed.
- Questions go to the terminal. A password or a code for a sign-in is never shown, only a `*`
  for each character, and that only until Enter.
- An error is one line that starts with `twarrant`. An unexpected failure says
  `INTERNAL` and never repeats the underlying error's text.
- Text from outside, such as arguments, scripts and what they print, is never printed
  raw: every control, format and line-separator character, and every other one that can't be seen or only looks
  like a space, appears as `\u{…}` with its code point in hexadecimal.
- If nobody reads the output any more, that is not an error: the exit code stays.
- Wording may change within v1. Exit codes, the stream used and the output of
  `version` may not.

## Fixture format

`cases` is a list. Each case runs the executable once, with `args`, and compares:

- `exitCode`: equal.
- `stdout`, `stderr`: exactly one rule each. `equals` is the whole stream;
  `matches` is a regular expression, without flags, that the stream must match.
  Before comparing, `\r\n` counts as `\n`.
