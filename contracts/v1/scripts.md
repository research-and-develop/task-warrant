# Scripts, contract v1

The standard for every script that TaskWarrant is to run: it says in its first lines what it is and
what it needs. The operator reads it once and trusts it. **Running one comes with the next version of this
contract;** so far it can be written, checked and trusted. Any implementation must pass
[`tests/fixtures/v1/scripts.json`](../../tests/fixtures/v1/scripts.json) and
[`tests/integration/scripts.contract.test.ts`](../../tests/integration/scripts.contract.test.ts).

In the fixture `script` holds the lines of a file, each with a line end after it; `is` is what `twarrant scripts --json` says of it, and `wrong`
the lines of its `problems`.

## The first lines

```sh
#!/usr/bin/env bash
# twarrant: disk-report
# about: Which disks of a server are nearly full
# changes: nothing
# secret: DB_PASSWORD
# arg: limit number 1 100
# arg: kind one-of data logs
# arg: service name
# file: lib/format.sh

df --output=pcent,target | …
```

They are comments of the language, with `#`, in JavaScript with `//`, from the second line on. Each is
`# <key>: <value>` with exactly one space after `#` and `:`. The first line that is no comment ends them, so an empty line comes
before any other comment.

| Key | How often | Value |
| --- | --- | --- |
| line 1 | once | `#!/usr/bin/env` or a `bin` folder, and `bash`, `sh`, `python3` or `node`, without options |
| `twarrant` | once, first | the name: 1 to 64 of `a`–`z`, `0`–`9` and `-`, which is not at an end. The name of the file doesn't matter |
| `about` | once | what it is for, up to 200 characters, with single spaces and no word over 60 |
| `changes` | once | `nothing` if it only reads, otherwise what it changes, written like `about` |
| `secret` | up to 20 | a variable of the environment, `A`–`Z`, `0`–`9` and `_`. It will hold the value for the target. Not one that a shell, a language or TaskWarrant uses itself, such as `PATH`, `BASH_ENV` or `ARG_X` |
| `arg` | up to 20 | what an agent has to choose: a name of `a`–`z`, `0`–`9` and `-`, and one of the kinds below. It will be in `ARG_` and that name in capital letters, with `_` for `-` |
| `file` | up to 20 | another file that it uses, by its path from the folder of the script, with `/`. Only below that folder, and no link |

| Kind of `arg` | Allows |
| --- | --- |
| `number <smallest> <largest>` | whole numbers between them, both included, from 0 on |
| `one-of <word> <word> …` | one of these 2 to 50 words, of letters, digits, `.`, `_` and `-`, beginning with a letter or a digit |
| `name` | 1 to 100 letters, digits, `_` and `-`, beginning with a letter |

There is no free text. No value that is allowed is a sign for a shell, an option, a path or an address on the internet. **A `name`
can still be the name of anything:** a command, a variable, or a computer in the same network. So a script never runs one, never
reckons with one, and sends nothing to a place that one names. Where that is needed, it uses `one-of`.

- **Anything else is wrong:** an unknown key, one twice, an empty comment, a value that doesn't fit.
- **Text only,** UTF-8, no control characters but tab and line end, no line ends but `\n` and those of Windows, and in
  Python no line that asks for another encoding; the script and its files together
  at most 100 KiB.
- **The same script** is the same text and the same files. The line ends of Windows count as those of Linux. The name of
  the file and the time of its last change don't count.

## Checking

`twarrant scripts [file or folder] [--json] [--data <folder>]` needs no service and no sign-in, and
changes nothing. An agent uses it to see whether its script is right.

- **Without a place** it lists the trusted scripts, one per line.
- **With one** it reads that script, or all in that folder and below, and says how each stands. It leaves out links,
  folders that begin with `.`, and `node_modules`. A program that has `twarrant:` in its first ten lines in any other
  form, such as in `/* */`, is `wrong`. Other programs in there are counted, not judged. If none is right, it shows how one begins.
- **Exit code 1** when one of them is wrong, there is no such place, or the list of trusted scripts is damaged.

`--json` prints one object per line. Every line has `state`; new fields and states may come:

| `state` | Means | Fields |
| --- | --- | --- |
| `trusted` | exactly this one is trusted | `name`, `checksum`, `language`, `about`, `changes` (null: nothing), `secrets`, `arguments`, `files`; with a place `place`, without one `trusted`, the time |
| `new` | none of this name is trusted | the same |
| `changed` | another version is trusted | the same |
| `unreadable` | it is trusted, and the copy of the service is gone or was changed | the same; without a place only `name`, `checksum`, `trusted` |
| `wrong` | it can't be trusted | `place`, `problems`: a list of `path` (null: the script itself), `line` (from 1, or null) and `expected`, a text for whoever writes it |

What is trusted is known from the folder of the service, which every program of the account can change.
`trust` checks it against the [sign-in](service.md#the-sign-in).

## Trusting

| Command | Does | Exit code 1 when |
| --- | --- | --- |
| `twarrant trust <file or folder>...` | shows each that isn't trusted, and asks. After the last one it asks for the sign-in, once | nothing was trusted |
| `twarrant untrust <script>...` | takes trust away from all of these, after a sign-in | one of them isn't trusted; then nothing has changed |

- **What is shown:** a new one whole; of a changed one the lines that changed, with some around them. Then, right above the
  question, what it is for, which secrets it gets and what it changes, with `(NEW)` at what the trusted version didn't have. Long lines are
  broken, what can't be seen is shown as its code, and after every 400 rows it asks before it goes on.
- **For each** Enter trusts it, `s` skips it, and Ctrl+C ends all of it. Wrong ones are named and left out.
- **All or none:** what was accepted counts once the sign-in is done, for up to 50 scripts at a time. A service trusts up to 500.
- **What was shown is what is trusted,** also when the file changes meanwhile. The service keeps a copy.
- **It gives no agent anything,** and doesn't lock. On the [page](service.md#the-page) it takes the two words, like a change of
  the sign-in.
- **Every change of a trusted script,** by whomever, makes it `changed`: that version isn't trusted.
- **If the list of trusted scripts is damaged,** none is trusted. `trust` says so and asks before it begins a new one.
- **Setting up the sign-in anew** takes trust away from all.
- The [audit log](audit.md) and the [notices](notices.md) tell of both commands.
