# `twarrant` command line, contract v1

Public behaviour of the `twarrant` executable. Any implementation must pass the
cases in [`tests/fixtures/v1/cli.json`](../../tests/fixtures/v1/cli.json)
([how they are matched](#fixture-format)).

## Commands

| Command | Result on stdout |
| --- | --- |
| `twarrant --help`, `-h`, `help` | what TaskWarrant is, the usage line and one line per command |
| `twarrant version` | the version and nothing else, on one line |
| `twarrant mcp --environment demo` | an [MCP server](mcp.md) for one client, until that client goes. `demo` is the only environment, and it must be named |
| `twarrant <command> --help`, `-h` | the usage of that command; the command does not run |

All of these work offline, without configuration and without a service.

## Exit codes

| Code | Meaning |
| ---: | --- |
| 0 | done |
| 1 | the command was understood and failed |
| 2 | the command line is wrong (no command, unknown command, unknown option, an option given twice, missing or unknown value, unexpected argument); nothing was done |

## Output

- Results go to stdout, problems to stderr. On exit codes 1 and 2 stdout is empty,
  except that `mcp` may have answered before it failed with 1.
- An error is one line that starts with `twarrant`. An unexpected failure says
  `INTERNAL` and never repeats the underlying error's text.
- Text from outside (arguments, later also targets and scripts) is never printed
  raw: every control, format and line-separator character appears as `\u{…}`
  with its code point in hexadecimal.
- If nobody reads the output any more, that is not an error: the exit code stays.
- Wording may change within v1. Exit codes, the stream used and the output of
  `version` may not.

## Fixture format

`cases` is a list. Each case runs the executable once, with `args`, and compares:

- `exitCode`: equal.
- `stdout`, `stderr`: exactly one rule each. `equals` is the whole stream;
  `matches` is a regular expression, without flags, that the stream must match.
  Before comparing, `\r\n` counts as `\n`.
