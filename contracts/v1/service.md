# The service, contract v1

`twarrantd` decides, runs the jobs and keeps what belongs to them, for all agents of one
account on one machine. Any implementation must pass
[`tests/fixtures/v1/twarrantd.json`](../../tests/fixtures/v1/twarrantd.json), written like
the [fixture of `twarrant`](cli.md#fixture-format), and
[`tests/integration/service.contract.test.ts`](../../tests/integration/service.contract.test.ts)
and [`sign-in.contract.test.ts`](../../tests/integration/sign-in.contract.test.ts), which types
into a real terminal, and
[`page.contract.test.ts`](../../tests/integration/page.contract.test.ts), which adds a real browser.

## Running it

`twarrantd [--page-port <port>|none] [--data <folder>]` serves until Ctrl+C, a polite kill or
the end of its terminal. Then it locks, waits for the jobs, and exits with code 0. The [exit codes](cli.md#exit-codes)
and rules for [output](cli.md#output) are those of `twarrant`.

- **One service per folder.** A second one exits with 1 and changes nothing. After a
  crash or a kill it can simply be started again.
- **It starts locked** and stays so until somebody [unlocks](#unlocking) it.
- **What survives a restart:** the [audit log](audit.md), the [sign-in](#the-sign-in), the [servers](#servers) with their secrets, and the
  [trusted scripts](scripts.md). Plans, jobs and the session are gone.
- **The [page](#the-page)** is at `http://localhost:27613` as long as the service runs, in WSL at
  27614. `--page-port` takes another port from 1024 on, `0` any free one, `none` no page. If it
  can't have the port, the service runs without a page and says why.
- **A sign-in from a later version** stops the start, and stays as it is.
- **Folder:** `.taskwarrant` in the user's home, or the one that `--data` names. It must
  belong to the user alone. Linux refuses any other mode than 700; on Windows, choose a
  folder where nobody else has access. Windows and WSL are two systems, so a service in
  one is not seen or locked from the other.

## Agents

`twarrant clients` works on the folder, with or without a service:

| Command | Does | Exit code 1 when |
| --- | --- | --- |
| `clients add <name>` | makes a key, and prints the command that connects the agent and the one that unlocks it | the name has one: it is never replaced |
| `clients remove <name>` | deletes the key. The next call of that agent fails; its jobs go on to their own end | there is none |
| `clients list` | one name per line, in order | |

A name has 1 to 32 characters `a`–`z`, `0`–`9` and `-`, and doesn't start with `-`. All
processes with the same name are one client: they see the same plans and jobs, also after
the key was made anew. At most 16 of them can be connected.

**A key separates agents that don't look for the others' keys.** Every program that runs
under the same account can read all keys in the folder.

**A key alone gives nothing.** What an agent may run comes from an [unlock](#unlocking) that names it.

## The operator

| Command | Prints | Exit code 1 when |
| --- | --- | --- |
| `twarrant status` | `session` with `open` and its end, or `locked`; how many `agents` are connected; how many `jobs` are running, and how many servers wait for their turn; more lines only for what needs attention, such as a second factor that is off | no service answers |
| `twarrant lock` | `locked`. From then on nothing starts, and every job was told to stop. It waits for that at most about five seconds. Jobs that did not confirm it are counted on stderr | none is running, or it is **not** certain that it is locked. stderr says which |

Neither needs a sign-in: one shows no names, the other only takes away. `lock` keeps
trying for 30 seconds when there is a service that doesn't answer, and no other command
can use up its turn. Both understand services of
other versions.

## The sign-in

All commands from here on ask a person. They need the service, and a terminal for input,
output and errors. Without one they exit with 1 and change nothing. A password or a code
comes from there or from the [page](#the-page), and from nowhere else. Ctrl+C at a question ends them with 1, and nothing was opened or
changed. While the service is at work it ends them too, and `twarrant status` says how it stands.

| Command | Does |
| --- | --- |
| `twarrant setup` | chooses a password, hands a secret to an authenticator app, as a QR code and as text, and shows eight recovery codes. Exit code 1 when there is a sign-in already |
| `twarrant password` | changes the password |
| `twarrant second-factor` | shows [what there is](#the-second-factor) |
| `twarrant second-factor add <name>` | adds a passkey, on the page |
| `twarrant second-factor remove <name>` | takes a passkey away, or with `app` the app. Exit code 1 for the last one |
| `twarrant second-factor new` | a new secret and new recovery codes, and no passkeys. The old ones count until the end of it, and never after. Also turns the second factor on again |
| `twarrant second-factor off` | from then on the password is enough, and `twarrant status` says so. No passkeys, no codes |

- **Password:** 15 to 256 characters, no other rule. Different ways to type the same
  character are the same. **Nobody can recover it, and without it the [secrets of the servers](#secrets) are lost too,** unless there is a [backup](#backup).
- **Code:** of an app that knows RFC 6238 with SHA-1, 6 digits and 30 seconds. The code before
  and the one after count too. Each works once, and then none before it.
- **Recovery code:** works once instead of a code, never instead of the password. Small
  letters, spaces and dashes don't matter. For an unlock it is used up as soon as it was
  right, for a change once that is done.
- **Wrong:** the answer doesn't say which of the two it was, and takes a second. Five wrong
  codes with the right password cause a pause for codes of the app: a minute, and twice as
  long after each further one, up to a day. Recovery codes and passkeys still work. Wrong
  passwords and wrong passkeys cause no pause. The next sign-in tells how many there were.
- **A change locks,** except that of the [trusted scripts](scripts.md#trusting), the [servers](#servers) and their secrets. It counts once its last question is answered; before that,
  everything is as it was. What can't be recorded or written down doesn't happen.
- **At most one is signed in,** for two minutes to unlock and ten for a change. A newer
  sign-in ends it, and so does a lock.
- **Starting over:** stop the service, delete the file `sign-in` in its folder, start it, and run
  `twarrant setup`. That begins without servers and secrets. So can every program that runs under the same account.

### The second factor

It is an app, up to 20 passkeys, or both. Recovery codes come with the app and stay when it is
taken away.

- **A passkey** has a name like an agent's, but never `app`. It counts only on the page, for this
  address, and only with a finger, a face or a PIN. It is added once it has been used on
  the page, so one that doesn't work is never kept.
- **Without the app** the terminal takes a recovery code, so the app can't go when none is left. The
  last factor can't be removed, and while there is none a passkey can't be added: there would be no recovery codes.
- **`add` always signs in on the page,** because whoever hands in a passkey must have typed the
  password there.

### The page

Where the service has a page, Enter alone at `Password:` leaves the sign-in to it. The terminal
shows a link and two words, opens the link in the browser, and waits.

1. For an unlock the page shows the same two words. Others mean that somebody else began that
   sign-in: close it. **For a change of the password or the second factor, for [servers](#servers) and their secrets, and to
   [trust scripts](scripts.md#trusting), you type the words there,** and the page doesn't show them. Wrong ones count as no attempt, and nothing else is looked at. The link works once, for one page. Another link, or none, gets nothing and disturbs nobody.
2. The password goes there, with a code or a passkey. After three wrong answers it is over.
3. The terminal that began it goes on as after a sign-in of its own. **The page itself opens and
   changes nothing:** what happens is shown and confirmed in that terminal. So a page that another
   program began for an unlock signs in that program, and it can then open sessions. It can't change
   the password, the second factor or a server, or trust a script: that needs words that your terminal doesn't show.

- **One attempt at a time.** A newer one ends it, and so do two minutes, a lock, and the end of the
  command. Adding a passkey may take ten minutes more.
- **The browser is opened** with the system's own opener. Not over SSH, not on Linux without a
  desktop, and not with `BROWSER=none`: then the terminal only shows the link.
- **The name** beside the password is for a password manager only. The service never gets it.
- **At the end a button closes the page.** Browsers allow that for a tab that the terminal opened, and
  otherwise the page says that they don't.
- **Only this computer** can reach it. It never keeps anything in the browser.

## Unlocking

`twarrant unlock [agent...] [--all] [--for <time>] [--read-only] [--only <script>,<script>...] [--on <server>,<server>...]` signs in, shows what would open, and opens
exactly that when Enter is pressed.

- **For whom:** the agents named; or, with `--all`, all that have a key at that moment; or
  those of the last unlock. Names typed at the last question change it, and it is asked
  again. One unlock is for at most 100 agents.
- **An agent that no unlock was for yet** is marked as new. Without its name or `--all` it
  stays closed. A key that is made later gets nothing.
- **Which scripts:** every [trusted one](scripts.md#trusting), on every [server](#servers) that has all it needs. A server or a secret that is added later counts at once. A script that is trusted later is open as well, and a new version
  counts at once, without another unlock. The offer says how many there are, and names those that can change something, up to twenty.
- **Less than that,** for this unlock only. The next one without them opens everything again:
  - `--read-only`: only scripts that say that they change nothing. One whose new version begins to change something is closed from then on.
  - `--only disk-report,hello-world`: only these. Exit code 1 when one of them isn't trusted.
  - `--on web-01,'db-*'`: only these servers, where `*` stands for any characters. The offer names every one of them, and says how many stay closed. **One that is added later stays closed too,** also under the name of one that was removed. Exit code 1 when a name or a
    pattern fits no server. Put a pattern in quotes, or the shell may take it for files.
- **Trusted scripts that can't be read** stay closed, and the offer says so.
- **How long:** `30m`, `8h`, `90d`, at most ten years, or `never`. Eight hours if left out.
- **Before the offer** it says when the last unlock was and with which factor, and how many
  [notices](notices.md) came since. An unlock that was somebody else's is seen there.
- **An open session is replaced,** and its jobs are stopped, also those that wait for their turn. How many is said before.
- **It says what is missing:** secrets that a script wants and that no server has, with the command for each.
- **It warns, and closes nothing for it:** of secrets that end within 14 days or have ended, each with its servers; of secrets without an [end](#secrets); and when there are servers and no [backup](#backup).

## Servers

A server is a place where scripts can work. TaskWarrant keeps its address, a login of its own and its [secrets](#secrets), encrypted. They can be read only between an unlock and the next lock or the end of the session.

| Command | Does |
| --- | --- |
| `twarrant servers` | lists them, with the names of their secrets. No sign-in, but exit code 1 while locked. `--json` prints one object per line: `name`, `login` (null, or `user`, `address`, `port`, `identity`, `is_old`), `secrets`, their names, and `ends`, for each name a day, `never`, or null when nobody said it |
| `twarrant servers add <name> [<user>@<address>[:<port>]] [--new-user]` | adds one. Without an address it is only a name, for scripts that work on this computer or with a service on the internet |
| `twarrant servers change <name> [<user>@<address>[:<port>]]` | another address or user, or a new identity after the server was installed again. Its key and its secrets stay |
| `twarrant servers check <name>` | tries the login |
| `twarrant servers remove <name>` | forgets it and its secrets, stops what runs there, and shows the line to take off the server |

A name has 1 to 63 small letters, digits, `.` and `-`. An IPv6 address stands in brackets. There can be 200 servers, and the same one can be there twice, with
different users.

- **First a look, then the sign-in.** `add` and `change` ask the server who it is, and log in nowhere. They show its identity as
  `ssh-keygen -l` does, and whether the `ssh` of the operator has the same one on record. If that has **another** one, Enter isn't enough:
  `yes` has to be typed. What was confirmed is the only server that is ever talked to under that name.
- **Each server gets a key of its own,** made by TaskWarrant. The command shows the line for `~/.ssh/authorized_keys`, ready to be pasted, and tries the login
  until it works. The private half never leaves the service, and no key of the operator is used.
- **`--new-user`** shows a block instead, to be pasted once by somebody with `sudo`. It makes that user without a password, with this key and with all
  rights of `sudo`. Pasted twice, it changes nothing. It works on Ubuntu, Debian, Alpine, Fedora, Rocky and Alma, and installs `sudo` where it is missing.
- **The key exchange has to be hybrid,** classical and post-quantum, which OpenSSH can do from 8.9 on. On Rocky, Alma and Red Hat 9 the system has switched it off, and the warning names the command for that. A server without it can be added after a
  warning. It is marked `OLD ENCRYPTION`, and the first `check` after that has changed ends the exception by itself.
- **Exit code 1** when the login was not proved. The server is kept all the same, and `check` tries it again.
- **It counts at once** when a session is open. None of these locks.
- **If the file with the servers is damaged or gone,** nothing opens, and `unlock` says so. [`restore`](#backup) brings it back, and `servers add` asks before it begins a new one. One that a later version wrote is not damaged: it is refused, and nothing replaces it.

### Secrets

| Command | Does |
| --- | --- |
| `twarrant secrets set <NAME> <server>...` | asks for the value, hidden, and until when it works, and keeps both for all these servers |
| `twarrant secrets ends <NAME> <end> <server>...` | another end for the value that is there |
| `twarrant secrets remove <NAME> <server>...` | forgets it on all of them |

- **The name** is what a script writes in its [`secret` line](scripts.md#the-first-lines). A script gets the value of the server it runs on.
- **The value** is one line of 8 to 4,096 characters. A shorter one can't be hidden reliably in what a script prints. Of several pasted lines nothing is taken.
- **It is never shown again,** by no command, in no log and in no error. A server can have 20, and all of them together 4 MiB.
- **The end** is the last day on which it works: a day such as `2027-06-30`, `90d` for so many days from now, or `never`, which has to be said. It goes by the day of this computer. **After it the
  secret is still given to scripts:** the date is a note, and only warns. An unlock begins 14 days before. In a session that stays open there is a [notice](notices.md) 14 days before, 3 days before and on the day.
- **All or none:** when one of the servers doesn't exist, nothing changes, and the exit code is 1.

### Backup

Off until it is switched on. Then every change of the servers and their secrets also goes, encrypted, to a folder of the operator: of a cloud, on another computer, on a stick. TaskWarrant itself sends nothing anywhere.
What the file looks like: [backup](backup.md).

| Command | Does |
| --- | --- |
| `twarrant backup on <folder> [--new-key]` | switches it on, shows the recovery key, and wants it back from where it is kept now. When it is on already, only the folder changes, unless `--new-key` is there |
| `twarrant backup` | the folder and the newest copy, while unlocked. Writes it if it is missing. Exit code 1 when that fails, or while locked |
| `twarrant backup check [file]` | asks for the recovery key and says what is in the newest copy, or in that one, compared with now. Changes nothing |
| `twarrant backup off` | ends it. The copies stay |
| `twarrant restore <file or folder>` | replaces everything by what is in the copy, or in the newest one of that folder |

- **The recovery key** opens a copy without this computer, the password and the second factor. It is shown once, by no command again, and stands in no log. The backup begins only when the key was given back.
  **Whoever has it and a copy has everything,** so the two belong in different places. Without it a copy is worthless.
- **Ten copies stay:** the five newest, and the last one of each of five earlier days. Only files with our exact form of name, of the same vault and with a lower number are removed, and only after the new one was written and read back.
  A secret that was taken away stays in older copies until they go.
- **A folder that can't be reached takes nothing back.** The change counts, stderr says that there is no backup of it, and the exit code stays. The next unlock tries again. Copying is the last thing that a command does: when the folder
  hangs, everything else is done already, and it says so after three seconds.
- **Nothing newer is written over.** When the folder of TaskWarrant was set back to an older state, or exists twice, the copies there have the same or higher numbers with something else in them. Then nothing is written, and it says so. `backup on <folder> --new-key` begins a new one beside them.
- **Before anything is restored,** it says when and where the copy was made, which servers come back, what would change on those that are here, and what would be **lost**, all by name only. If anything here would change or go, `yes` has to be typed.
- **A restore locks first,** so no job goes on with what was before. Then everything is replaced at once. Trusted scripts, agents, the sign-in and the audit log stay as they are here.
- **Without a backup here,** it goes on in the folder of the restored copy, with the same key.
- **After a lost password, or a lost phone with all recovery codes:** stop `twarrantd`, rename its folder, start it, `twarrant setup`, `twarrant restore <folder>`. Then trust the scripts and add the agents again.

