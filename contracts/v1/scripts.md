# Scripts, contract v1

The standard for every script that TaskWarrant is to run: it says in its first lines what it is and
what it needs. The operator reads it once and trusts it. Then agents can [run](jobs.md) it, as far as an [unlock](service.md#unlocking) allows. All
secrets are made up so far. Any implementation must pass
[`tests/fixtures/v1/scripts.json`](../../tests/fixtures/v1/scripts.json),
[`scripts.contract.test.ts`](../../tests/integration/scripts.contract.test.ts) and
[`try.contract.test.ts`](../../tests/integration/try.contract.test.ts).

In the fixture `script` holds the lines of a file, each with a line end after it; `is` is what `twarrant scripts --json` says of it, and `wrong`
the lines of its `problems`.

`twarrant help scripts` prints the short form, for whoever writes a script in another repository. It works without this file.

## The first lines

```sh
#!/usr/bin/env bash
# twarrant: disk-report
# about: Which disks of a server are nearly full
# changes: nothing
# minutes: 5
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
| `login` | at most once | `ssh`, if it works on the target itself. Then `ssh "$TWARRANT_TARGET" <command>` [logs in there](#logging-in) |
| `minutes` | at most once | how long it may take, 1 to 60. Without it, one minute |
| `secret` | up to 20 | a variable of the environment, `A`–`Z`, `0`–`9` and `_`. It will hold the value for the target. Not one that a shell, a language or TaskWarrant uses itself, such as `PATH`, `BASH_ENV` or `ARG_X` |
| `arg` | up to 20 | what an agent has to choose: a name of `a`–`z`, `0`–`9` and `-`, and one of the kinds below. It will be in `ARG_` and that name in capital letters, with `_` for `-` |
| `file` | up to 20 | another file that it uses, by its path from the folder of the script, with `/`. Only below that folder, and no link |

| Kind of `arg` | Allows |
| --- | --- |
| `number <smallest> <largest>` | whole numbers between them, both included, from 0 on |
| `one-of <word> <word> …` | one of these 2 to 50 words, of letters, digits, `.`, `_` and `-`, beginning with a letter or a digit |
| `name` | 1 to 100 letters, digits, `_` and `-`, beginning with a letter |

There is no free text. No value that is allowed is a sign for a shell, an option or a path, and only a word of `one-of` can be an address on the
internet: it stands in the script, so you have read it. **A `name`
can still be the name of anything:** a command, a variable, or a computer in the same network. So a script never runs one, never
reckons with one, and sends nothing to a place that one names. Where that is needed, it uses `one-of`.

- **Anything else is wrong:** an unknown key, one twice, an empty comment, a value that doesn't fit.
- **Text only,** UTF-8, no control characters but tab and line end, no line ends but `\n` and those of Windows, and
  no line that asks Python for another encoding, whatever the language of the script; the script and its files together
  at most 100 KiB.
- **The same script** is the same text and the same files. The line ends of Windows count as those of Linux. The name of
  the file and the time of its last change don't count.

## Checking

`twarrant scripts [file or folder] [--json] [--data <folder>]` needs no service and no sign-in, and
changes nothing. An agent uses it to see whether its script is right.

- **Without a place** it lists the trusted scripts, one per line.
- **With one** it reads that script, or all in that folder and below, and says how each stands. It leaves out links,
  folders that begin with `.`, and `node_modules`. A program that has `twarrant:` in its first ten lines in any other
  form, such as in `/* */`, is `wrong`. So is one that isn't UTF-8. Other programs in there are counted, not judged. If none is right, it shows how one begins.
- **Exit code 1** when one of them is wrong, there is no such place, or the list of trusted scripts is damaged.

`--json` prints one object per line. Every line has `state`; new fields and states may come:

| `state` | Means | Fields |
| --- | --- | --- |
| `trusted` | exactly this one is trusted | `name`, `checksum`, `language`, `about`, `changes` (null: nothing), `login` (null: none), `minutes`, `secrets`, `arguments`, `files`; with a place `place`, without one `trusted`, the time |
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
| `twarrant untrust <script>...` | takes trust away from all of these, after a sign-in, and stops them where they run | one of them isn't trusted; then nothing has changed |

- **What is shown:** a new one whole; of a changed one the lines that changed, with some around them. Then, right above the
  question, what it is for, how long it may take, whether it logs in, which secrets it gets and what it changes, with `(NEW)` at what the trusted version didn't have. Long lines are
  broken, what can't be seen is shown as its code, and after every 400 rows it asks before it goes on.
- **For each** Enter trusts it, `s` skips it, and Ctrl+C ends all of it. Wrong ones are named and left out.
- **All or none:** what was accepted counts once the sign-in is done, for up to 50 scripts at a time. A service trusts up to 500.
- **What was shown is what is trusted,** also when the file changes meanwhile. The service keeps a copy.
- **It counts at once** for every agent for which a session is open and covers it, and it says for whom that is. What runs already ends with
  the version it began with. While nothing is open it gives no agent anything. It never locks.
- **It says which secrets are missing** on all servers, with the command for each.
- **Agents see all that a script prints,** and it reminds of that. Only its own secrets are [replaced](#running).
- On the [page](service.md#the-page) it takes the two words, like a change of
  the sign-in.
- **Every change of a trusted script,** by whomever, makes it `changed`: that version isn't trusted.
- **If the list of trusted scripts is damaged,** none is trusted. `trust` says so and asks before it begins a new one.
- **Setting up the sign-in anew** takes trust away from all.
- The [audit log](audit.md) and the [notices](notices.md) tell of both commands.

## The library

Four scripts come with TaskWarrant, in the folder `library`. `twarrant help servers` names it. They have no special rights, and none is trusted by itself.

| Script | Arguments | Changes |
| --- | --- | --- |
| `study-server` | | nothing. It says what the server is and what runs there, in names, versions and states, and never reads where passwords stand |
| `check-server` | `show`: `all` or `problems` | nothing. It says `OK`, `PROBLEM` or `NOT SEEN` to each point of safety. `problems` is the short form for many servers, without `OK` and without advice |
| `secure-logins` | `do`: `apply` or `undo`; `root`: `with-key` or `never` | who can log in over SSH: nobody with a password any more |
| `automatic-updates` | `do`: `apply` or `undo` | the server installs security updates by itself, on Alpine all of its version |

- **For** Ubuntu, Debian, Alpine, Fedora, Rocky and Alma. Elsewhere the last two change nothing.
- **The last two end with** 0 when it is done or was so already, 3 when they changed nothing and say why, and 4 when it went wrong. `secure-logins` has then taken everything back.
- **`secure-logins` can't shut anybody out unseen.** It changes nothing while only TaskWarrant has a key for a user that can administer the server, or where somebody set up something it
  doesn't understand. It proves each change with a second login, and without that proof the server takes it back by itself within a minute, also when everything here is gone.
  It names those who have a password and no key.

## Running

The service runs a script when an agent [asks for a job](jobs.md). `twarrant try <script> [<argument>=<value>...] [--target <name>]` runs one
the same way, so that the operator sees what an agent will get. It needs no service and no sign-in. What the
script printed goes to stdout, its errors and what `twarrant` says to stderr. Without `--target` the target is called `example`.
The exit code is 0 when that of the script is 0, 2 when an argument is wrong or missing, and otherwise 1.

| A script gets | |
| --- | --- |
| our copy of it | the one that was trusted, with the files it names, in a new folder. It runs in that folder |
| `TWARRANT_TARGET` | the name of the target |
| `ARG_…` | every argument, in capital letters, with `_` for `-` |
| its secrets | under the names in its first lines. If one is missing, it isn't started |
| `HOME` and `TMPDIR` | empty folders of this run, on Windows also under the names that are usual there. They are deleted afterwards. `/tmp` is the one of the computer, so use `mktemp` or `$TMPDIR` |
| `PATH` | that of whoever started `twarrantd` or `twarrant try`, without entries that depend on the current folder. On Windows the programs of Git for Windows come first |

- **Nothing else of the operator's environment,** so `ssh`, `git` or `docker` don't find their logins by themselves. For that `ssh`, `scp`
  and `sftp` get settings of their own on Linux, and `git` gets no store of passwords. It isn't a wall: a script that names the operator's folder can read
  it, one that calls `/usr/bin/ssh` by its path gets their keys, and a program of Windows can use what Windows itself keeps for the account. The `ssh` of
  Windows does that too: it takes the operator's keys whatever `HOME` says. It is found when a script names its path, or in Python and Node when Git for Windows isn't installed.
- **No input.** A script that asks a question gets the end of the input as its answer.
- **UTF-8** for Bash, Python and Node. A Node script may be of either kind of module.
- **An argument that is the name of a secret** or of another argument of the script is refused.

### Logging in

A script with `# login: ssh` reaches its target with `ssh`, `scp` or `sftp`, by the name in `TWARRANT_TARGET`. Address, user and port are
set already, by [`twarrant servers`](service.md#servers).

- **It never has the key.** A small service signs each login as long as the script runs, and is gone with it. It leads to this one target only.
- **The identity of the server must be the one on record,** and the key exchange must be hybrid, classical and post-quantum together, unless the operator
  allowed an old server. Otherwise `ssh` ends with 255 before it sends anything.
- **Nothing is asked,** no other key is tried, and ours isn't passed on to the server.
- **What it started on the server may go on after a stop here:** a command that prints nothing doesn't notice that nobody listens. So put `timeout 60` before
  such a command. When a script with a login was stopped, `may_still_run` of its [job](jobs.md) is true.
- **A password for `sudo` or a program on the server** goes through the input, never into the command, where everybody on that server can see it.
- **`twarrant try` can't log in:** it has made-up values only.

### How it ends

**It ends** by itself, after its minutes, when it is stopped, when it has printed more than 1 MiB, or when whoever started it is
gone. Then everything that it started ends as well, at once and also in the middle of a change. If
something may still run, or the folder couldn't be removed, that is said.

**What it printed** is passed on, with every secret replaced by its name, such as `[DB_PASSWORD]`: as it is, in Base64, as in a web address, as
in JSON and as `bash -x` shows it. Of one with several lines, such as a key, each longer line counts too, and so do 8 characters or more of its beginning at the
very end, where a script may have been cut off. A secret that was changed in any other way, or a shorter part, is
not recognised. In Base64 that also holds for a short secret inside something longer: fewer than 8 letters that belong to it alone stay, and so may one letter at each of its
ends. Then it is shortened to the beginning and the end: 24 KiB of the output and 8 KiB of the errors.

What follows for whoever writes one:

- **It must be able to run again after it was cut off anywhere.** Change one thing at a time, look first what is already done, and
  write files under another name before they take the place of the old one.
- **Nothing may go on after it:** no `docker run -d`, no scheduled task and no service of the system that does its work later. TaskWarrant can't end those. On Linux
  also no `sudo` for something that stays, and no `ssh-agent` without `ssh-agent -k`.
- **Only what belongs to the language** or stands in its `file` lines. Other packages are not part of what was trusted, and nothing
  checks whether one is used.
- **Print what helps to repair it.** The agent sees the errors too.

```sh
#!/usr/bin/env bash
# twarrant: rotate-notes
# about: Keep the notes of the last days, and pack the older ones
# changes: packs old notes in /srv/notes
# minutes: 5
# arg: days number 1 30

set -euo pipefail
find /srv/notes -name '*.txt' -mtime "+$ARG_DAYS" -print | while IFS= read -r note; do
  # Under another name first: a pack that was cut off is made again.
  gzip -c "$note" > "$note.gz.new"
  mv "$note.gz.new" "$note.gz"
  rm "$note"
  echo "packed $note"
done
```
