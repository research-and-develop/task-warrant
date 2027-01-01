---
type: reference
title: Design
updated: 2027-01-01
scope: [architecture, decisions, modules]
related: [project-brief, roadmap, development, plan-20261228-contract-and-decisions]
---

# Design

The decisions behind TaskWarrant and their reasons. The requirements are in the
[project brief](project-brief.md); this document records what was decided on top
of it.

## Shape

One codebase, one language, one release: a modular monolith in strict
TypeScript. The brief separates [trust boundaries](project-brief.md#3-trust-boundaries-and-data-flow)
by process and operating-system identity. Folders alone isolate nothing; they
keep the code ready for that split.

## Layers

What each folder may import. `tests/guards/layering.test.ts` enforces the table,
and a new folder under `src/` fails until it has an entry there.

| Folder | May import | Node built-ins | Why |
| --- | --- | --- | --- |
| `src/kit` | nothing, not even another module of the kit | none | [Reusable modules](#modules): another project can take one folder alone |
| `src/core` | `src/kit` | none | Decisions are pure functions over plain data, so a test can replay each one and another implementation can copy them |
| `src/wire` | nothing | none | Lines, a queue for a slow reader, and a pace: what both sides of a connection need. Apart from the kit, which has to do without `TextDecoder` |
| `src/service` | `src/core`, `src/kit` | `node:crypto` | Sessions and [jobs](#jobs). Knows the broker only as a port |
| `src/scripts` | `src/core`, `src/kit` | `node:crypto` | Which [scripts](#scripts-and-server-notes) are trusted: the list, the checksums, and the copies as bytes. Is handed a place to keep them, so it knows no folder |
| `src/script-files` | `src/core`, `src/kit` | `node:fs`, `node:path` | Finds and reads scripts in a repository. It can read any file, so it is apart from all that keeps or trusts one |
| `src/audit` | `src/core`, `src/kit` | `node:sqlite` | The [audit log](#the-audit-log) in its file: a writer, which fulfils the service's port, and a reader. Gets a path, so it knows no folder and no key |
| `src/notices` | `src/core`, `src/kit`, `src/audit` | none | [Notices](#notices): what of the log a person should hear, and when. Tells it to whoever is handed in, so it knows no channel |
| `src/sign-in` | `src/core`, `src/kit` | `node:crypto` | The [sign-in](#sign-in): password, codes, passkeys, and the sealed file as bytes. Knows no folder and no connection |
| `src/page` | `src/core`, `src/kit` | `node:http`, `node:fs` | [The page](#the-page): the listener, its rules for requests, HTML and style. It is handed what to call, so it knows no sign-in and no service |
| `src/page/browser` | nothing | none | The script of the page. It runs in the browser, with a `tsconfig` of its own, and is the only code that may use `fetch` |
| `src/opener` | nothing | `node:child_process` | Starts the browser with our address. It can start nothing else |
| `src/runner` | `src/core`, `src/kit`, `src/ssh` | `node:child_process`, `node:crypto`, `node:events`, those for files, and `node:stream` for a type | [Runs a script](#how-a-script-runs), and ends all that it started. With `src/opener` the only place that can start a program. Is told what to run, and never decides whether |
| `src/ssh` | `src/core` | `node:crypto`, `node:fs`, `node:net` | The keys for [servers](#servers), the small service that signs with one, and the settings of `ssh`. Starts no program |
| `src/vault` | `src/core`, `src/kit`, `src/ssh` | `node:crypto` | The [vault](#servers): servers, logins and secrets. Gets and gives bytes, so it knows no folder and reaches no network |
| `src/broker` | `src/core`, `src/kit` | none | The gate in front of the targets. Never sees a session |
| `src/environment` | `src/core`, `src/kit`, `src/service`, `src/broker` | none | The one place that connects service and broker, for the real servers and for the demo |
| `src/demo` | the same, and `src/environment` | none | Made-up servers and scripts. For the quick try it opens its own session, so it must have no way to the vault, to a real script or to a program |
| `src/mcp/protocol` | `src/kit`, `src/wire` | none | An MCP server for any tools. Knows nothing about TaskWarrant, so another project can take it together with these two |
| `src/mcp` | `src/core`, `src/kit`, `src/mcp/protocol` | none | The agent's side: five tools over the calls of one client. It belongs to the untrusted side, so it can't see the service, the broker or the operator's end of the link |
| `src/link` | `src/core`, `src/kit`, `src/wire` | none | What agents, the operator's commands and the service [say to each other](#between-the-agents-and-the-service), and both ends of it. Never sees a socket |
| `src/local` | nothing | those for files, sockets, TLS, SQLite and randomness | The data folder, the keys, the pipe, and for commands only the folder of the [backup](#backup). The only way to a socket but the page, and only on this machine |
| `src/cli` | all but `src/service`, `src/broker`, `src/daemon` | `node:crypto`, `node:fs`, `node:path`, `node:util` | `twarrant`: reads its own package file, prints, and connects an MCP client with the service or a demo of its own |
| `src/daemon` | `src/core`, `src/link`, `src/local`, `src/service`, `src/audit`, `src/sign-in`, `src/scripts`, `src/page`, `src/kit`, `src/vault`, `src/ssh`, `src/environment`, `src/broker`, `src/runner`, `src/cli` | `node:crypto` | `twarrantd`: connects everybody who comes with the service, and says who gets which side |
| `tests/integration` | `tests/lib` | what it needs to start a process | Tests any executable from the outside, so it must never see our code |

`tests/lib` holds what unit and integration tests share about the contracts. It
imports nothing of ours either.

## Modules

The pattern is **ports and adapters, put together in one place**. Extending
TaskWarrant means adding a folder and one line that lists it.

- **Port:** a small interface that says what the product needs, such as "tell the
  operator something" or "fetch this credential". It belongs to the side that uses it.
- **Adapter:** a module that fulfils a port in one way: Telegram, e-mail, OpenBao,
  a fake for tests. Adapters don't know each other.
- **One place that connects them:** the entry file of each program creates the
  adapters and passes them on. Nothing else chooses one.

The usual patterns, and what we use them for:

| Pattern | Here |
| --- | --- |
| Dependency injection | yes, as plain function arguments; no container |
| Factory | yes: `createX(what it needs)` returns the module |
| Strategy | yes: two adapters of one port are exactly that |
| Decorator | as a function that wraps a port, for example with a time limit. Not the `@` syntax, which Node can't run without a compiler |
| Observer | for notices only. A lost notice must never change a decision, so the audit log and locking are direct calls that can fail |
| Composition | always; classes don't inherit from each other |

**What can't be plugged in:** the decision, the permit and the audit log.
A module can offer a target or a channel, but never allow something.

**No loading at run time.** Modules are listed in the source and reviewed. A
folder that is searched for plugins would let anyone who can write a file there
run code beside the credentials.

**A port is written with its first adapter,** not before: with nothing to fulfil
it, its shape is a guess.

`src/kit` holds what knows nothing about warrants: `json` (strict parsing),
`schema` (checks and JSON Schema), `text` (safe terminal output), `diff` (what changed between two texts), `hide` (secrets in a text), `time` and `qr`. Others use a
module only through its `index.ts`. They become packages of their own when a
second project needs one. Guard: `layering`.

## How a request is decided

`decide` in `src/core/policy/decide.ts` is the only place that says yes. The
order of its questions is in the
[contract](../contracts/v1/jobs.md#decision), and it is what a refused
client can learn that sets it: format first, because that is public; then the
session; then the warrant, before the arguments are explained.

- A warrant is a list of allowances: which scripts, `all` or names; whether they may change something; and
  which targets. One allowance must cover the whole request.
- **It names no version, and is compared with what is trusted at each call.** So a new version counts at once, and
  `--read-only` stays true when a new version begins to change something.
- The client gets the status. The reason is a separate value for the operator.
- An allowed request gets a **permit**, the only thing the broker will accept. It
  holds the checked values, is frozen, and a copy of it is not a permit. That
  protects against our own mistakes, not against hostile code in the process.

## Jobs

What a client sees is in the [contract](../contracts/v1/jobs.md). Behind it:

- **Two sides.** `createService` returns `operator` and `forClient(id)`. A client's
  object holds no way to open, lock or name another client. Plans and jobs are kept
  per session and client, so a foreign id is simply not there.
- **A permit works once.** `run` decides again and passes the new permit to the
  broker, which checks that it is a real one, unused and not past its end. It names the checksum, and
  the copy is read and compared again before it runs.
- **A plan remembers the version,** so what an agent looked at is what runs, or `outdated`.
- **The service runs the scripts itself.** 32 at once held it up for 0.1 to 0.2 seconds, and a lock ended them in as
  much (tried on Windows and Linux, 2026-12-31). With 64 it was 1.5 seconds on Windows.
- **State first, waiting later.** A lock changes the state, stops the scripts, then
  writes to the journal. When the call returns it is effective, even if a script
  doesn't end or the journal fails. What did not confirm in time stays visible to
  the operator as `unconfirmed`.
- **Time.** A job ends at the first of its script's minutes, its warrant's end and the
  session's end. Only such short times get a timer: Node fires a timer for 30 days
  at once (tried on 26.15.1). The service's time never goes back, and when the clock
  is set back it goes on with the time that passes, so a session can't get longer.
- **A group is a list of servers and a turn.** Nothing in the broker or the runner knows it. `decide` is asked for each server when its turn comes, and the permit is made then, so a minute of waiting
  can't outlive a permission. Whenever a job is back, of whomever, the oldest group with a free place begins the next one. The answer is put together once, when all have ended.
- **Bounded.** Running jobs are limited per client and in all, plans and jobs per client. A script that
  doesn't end keeps its place among the running ones, also in later
  sessions, and every lock reports it until it returns.

**Not protected yet:** a permit is an object and can't leave its process:
when the broker gets a process of its own, it needs another proof.

## The agent's connection

What a client sees is in the [contract](../contracts/v1/mcp.md). Behind it:

- **A client can't hold anything up.** Reading never pauses, so the end of input and a
  cancellation are always seen. Answers wait in a bounded queue, and whoever lets it
  overflow counts as gone.
- **Never `process.stdout`.** On Windows, writing to a client that doesn't read
  freezes the whole process, and with it every time limit and the lock.
  `src/cli/stdio.ts` writes with `fs.write` instead, one write at a time, and tries
  again after `EAGAIN`, which a non-blocking pipe on Linux gives. Tried on 2026-12-28
  with Node 26.15.1 on Windows and 24.16.0 on Linux.
- **The way out.** A stuck write also blocks `process.exit`. After a second of grace
  the process kills itself.
- **Arguments are checked once,** by the client's object. The tools only describe them.
- **Waiting for a job** is asking the client's object again every 100 ms, in the process
  where that object is. So a lock is noticed like any other change, and the service needs
  no second way to report one.
- **Only an environment of its own is locked when the client goes.** With a service, the
  jobs go on, and an agent that comes back finds them.

## Between the agents and the service

What a user sees is in the [contract](../contracts/v1/service.md). Behind it, all tried on
2026-12-28 with Node 26.15.1 on Windows and 24.16.0 on Linux:

- **A local pipe with TLS 1.3 and a shared key.** Both sides prove that they have the key
  and never send it, so a program that takes the name of the service learns nothing. One
  suite only: `TLS_CHACHA20_POLY1305_SHA256` with `X25519MLKEM768`. The brief forbids a
  proof of our own, and Node offers no AES-256 with shared keys.
- **A name counts only if its key was asked for on that very connection.** On Linux, TLS
  lets a client in with a session kept from before, without asking, also after its key
  was removed. Such a connection has no name and is closed.
- **The key files are the list of agents.** The service looks at the file before each
  call, so removing a key needs no message to the service.
- **One service per folder,** held by an SQLite lock. Two that both clean up after a crash
  would otherwise both run on Linux, and a lock would reach only one. The system frees
  the lock when its process dies, so nobody has to judge whether a leftover is alive.
- **An open connection proves nothing.** It also opens while a service is suspended or
  dying. So the first answer counts, and has five seconds.
- **At the door,** 64 strangers have a place, and so has each name whose key was asked
  for. The oldest makes room. Against 900 connections that came again and again, every
  lock got through, the slowest after 3.3 seconds; with 16 places many did not.
- **A lock is never refused for asking too often,** and asks again when its answer is
  lost. Any program of the account can ask for the status in a loop, and that must not
  keep a lock out.
- **Limits count in the service and per name.** Those in `twarrant mcp` only protect the
  process itself: an agent can leave it out.
- **`summary` and `lock` never change,** nor does the way to say them. After an
  update, the new `twarrant lock` still has to stop the old service. An agent instead
  greets with the number of the format, and is told when it doesn't fit.
- **`unknown` is an answer.** When the connection breaks after a `run`, nobody knows
  whether the job started. Saying "not started" would make an agent run it twice.
- **The service writes nothing while it serves.** A Windows terminal in which somebody
  marks text takes no output, and that would hold up the lock.

## The audit log

What a user sees is in the [contract](../contracts/v1/audit.md). Behind it, tried on
2026-12-29 with Node 26.15.1 on Windows and 24.16.0 on Linux:

- **SQLite, one row per job.** A confirmed write takes about half a millisecond, and a
  killed process lost none. Another program that holds the file makes a write fail at
  once instead of waiting, because the lock would wait with it.
- **The start of a job is on the disk before the job runs.** An end that can't be written
  stays in memory and follows later. Everything else is lost then, and counted.
- **A crash needs no repair.** A job without an end says by itself that nobody knows it.
- **Refusals are counted, because an agent chooses their number and names.** A list would let it
  fill the disk. It can hide what it tried behind 100 other names, but not that it did.
- **A share per agent, and a minimum age.** With a share alone, an agent could bury one job
  under a million others in two days. So a full share stops its jobs instead.
- **Order and age don't come from the clock,** which can be wrong or changed: the order is a
  running number, the age counts how often the date changed between two entries.
- **`twarrant audit` reads the file itself.** It works after a crash, and a long question
  can't hold up the service. It closes the file before it prints, because the side
  file (`-wal`) grows as long as any reader is open.
- **A folder of its own.** After a crash the newest entries are only in the side file.
  Whoever moves the main file alone loses them, and SQLite deletes a side file it
  finds beside a new log. So the start refuses that.
- **What it can't do:** a disk that hangs instead of failing holds up the service, the lock
  included. And who runs under the operator's account can change the file. A seal wouldn't
  help, because the same program could make it anew. The protected mode does.

## Notices

What a user sees is in the [contract](../contracts/v1/notices.md). Behind it, decided by the owner on 2026-12-30:

- **A program of its own reads them from the audit log.** If the service told them itself, a channel that
  hangs could hold up the lock. The price: whoever doesn't run it hears of them at the next
  `twarrant unlock`.
- **One look is cheap:** 2 ms in a log with a million jobs, and the file is closed before anything is printed.
  So a window that hangs keeps nobody from writing.
- **What an agent can cause is summed up, what only the operator can cause never is.** So nobody can bury a
  wrong code under refusals.
- **Nothing is remembered on the disk.** A window begins with the last seven days, `unlock` with the last
  unlock.
- **A channel** is one function that is handed a notice, in `src/notices/follow.ts`. While it is slow
  or fails, nothing is looked at, and the next look sums up. A notice is data and no text, so that
  [Telegram](#telegram) can leave out names.
- **No notice has a link.** It names a command, or people learn to click on one.

## Words

| Word | Means |
| --- | --- |
| **session** | the operator's permission for agents to work now. It is *open* or *locked* |
| **warrant** | a grant for one client: trusted scripts on named targets, until a given end |
| **vault** | where the real credentials are kept. It is *sealed* or *unsealed*, never "locked", and the session does not change that |

A session is locked before the first unlock, after `twarrant lock`, when its end
has passed and after the service restarts. A sealed or unreachable vault does
not lock the session: the job is allowed and then fails.

## Decisions

Confirmed with the owner on 2026-12-24, unless marked *default*: a default was
chosen while building and can be changed cheaply.

| Decision | Reason |
| --- | --- |
| Node 26 LTS, installed through fnm, pinned in `.nvmrc` | LTS, and its permission model can deny the network |
| TypeScript 7.1 from the start | Fast enough to check everything every time; its parser API runs the guards |
| No third-party runtime packages; three reviewed development packages | Smallest supply chain; see [Dependencies](development.md#dependencies) |
| MCP tools carry the prefix `twarrant_`: `twarrant_scripts_list`, `twarrant_jobs_plan`, `twarrant_jobs_run`, `twarrant_jobs_status`, `twarrant_jobs_cancel` | A harness shows tools of many servers side by side |
| The MCP server is modelled on the owner's agent-hub and stricter (2026-12-28) | Known design; a security boundary refuses more |
| Both MCP generations: 2026-07-28, and 2025-11-25 with 2025-06-18 (2026-12-28) | Clients are moving to the new one, and many know only the older ones |
| `twarrant_jobs_status` waits up to 45 seconds (2026-12-31, before it was ten) | A script may take an hour. An agent asks again and again, and each question costs it tokens |
| After a restart an agent waits for an unlock, also with a session without an end (2026-12-28) | Otherwise whoever can restart the machine gets a session that works |
| Who asked the agent doesn't matter (2026-12-28) | An agent can't prove who is talking to it. Rights per colleague need a sign-in for each |
| Tools declare what they do; `twarrant_jobs_run` declares nothing (2026-12-28) | A client such as Codex asks a person before it, until the user allows it there. Calling it harmless would be false: a script may change something |
| Checks run on GitHub for every push, on Windows and Linux (2026-12-28) | Nobody can forget them. The workflow only reads and knows no secret |
| 50 tool calls at once, then 10 per second (2026-12-28) | MCP demands a limit; it also slows a client that floods the journal |
| While the session is locked, every well-formed request gets `locked`, whatever it names (2026-12-28) | A locked session reveals nothing about what exists |
| A refused request gets `denied` without the reason; the reason is kept for the operator (2026-12-28) | The agent can't use refusals to map the infrastructure; it can list what it may do |
| An open session stays open until its end or a lock. There is no idle lock (2026-12-28) | Agents must be able to work alone for the whole period, also when the operator is away |
| A session or warrant may have no end, but only if the operator says so; a missing end is refused (2026-12-28) | A server agent should run for months; that must never happen by omission |
| A malformed request is `invalid`, locked or not (2026-12-28) | It reveals only the published format |
| One allowance of one warrant must cover the whole request (2026-12-28) | Two grants together could permit what nobody granted |
| A schema module of our own instead of a port (2026-12-28) | It refuses unknown fields and needs no casts |
| [Ports and adapters](#modules), listed in the source (2026-12-28; the owner asked for modules, the pattern is a *default*) | New features plug in without touching the decision |
| Telegram may lock and send notices; an unlock is only requested there and takes a [sign-in](#sign-in) (2026-12-28) | [Telegram](#telegram): whoever can write in the chat could otherwise unlock |
| The first usable version has one [local vault](#local-vault); backup and sharing are optional (2026-12-28) | The common case is one machine, and it must not carry the cost of sync |
| A plan runs once, and running it again returns the same job (2026-12-28) | An agent that invents a new retry key each time would run a job twice |
| No queue: a job starts at once, or the answer is `busy` (2026-12-28) | A queue would hold work allowed under conditions that may have changed |
| After a lock a client can't read its earlier jobs; the operator can (2026-12-28) | A lock takes everything back |
| A job that can't be recorded doesn't start; a lock never waits for the record (2026-12-28) | The audit log of phase 2 is built in from the start |
| The vault has a simple and a protected mode (2026-12-28) | Setup stays easy, and nobody mistakes the easy mode for the safe one |
| Levels per target: look and operate (2026-12-28; "full" dropped on 2026-12-31) | Agents can work alone, and the operator decides where they may change something |
| [Trusted scripts](#scripts-and-server-notes) get their secrets injected, and nothing else runs (2026-12-31) | Simpler than a box with a way to ask from inside, and agents write what they need without a new version of TaskWarrant |
| The checksum alone decides whether a script is still trusted (2026-12-31) | The time of the last change is new at each Git clone, although nothing changed |
| An unlock opens every trusted script, those that change something too; choosing is possible, not necessary (2026-12-31) | The operator has read each of them. That was the decision |
| A new version counts at once, without another unlock (2026-12-31) | Trusting it takes the same sign-in as an unlock |
| [Servers](#servers) need a hybrid key exchange; an older one can be added after a warning, and the exception ends by itself (2026-12-31) | What is recorded today can't be read by a quantum computer later. Without the exception nobody could use this to upgrade an old server |
| Signatures need not be post-quantum yet; our keys are ECDSA P-384 (2026-12-31) | A signature can only be forged at the moment of a login. The vault names the kind of each key, so a better one can follow |
| A key of our own for each server, and the script never has it (2026-12-31) | It opens one server and can be taken away alone. A script can use it only while it runs |
| A secret belongs to a server and has at least 8 characters (2026-12-31) | A shorter one can't be hidden reliably in the output |
| An unlock opens all servers, and a new one counts at once (2026-12-31) | Adding one takes the same sign-in. With `--on` it opens only those that it shows (2027-01-01) |
| The service never touches the folder of the [backup](#backup); the command carries the copy there (2027-01-01) | Measured: four hanging calls to a dead network folder made a sign-in take 21 seconds instead of a quarter of one |
| The [backup](#backup) has a recovery key of its own, not the password (owner, 2027-01-01) | It lies in a cloud, where a password could be guessed without end. And it has to help after the password is lost |
| Ten copies: the five newest, and the last one of each of five earlier days (owner, 2027-01-01) | The last ten would all be from one evening with many changes |
| A secret whose end has passed is still given (owner, 2027-01-01) | The date is a note, and a wrong one must not stop a server |
| One call for several servers only for a script that reads (2027-01-01) | A mistake in one that changes something hits one server |
| An answer about several servers has each line once, with the servers that printed it (2027-01-01) | Measured with 100 made-up servers: no two printed the same as a whole, so putting equal outputs together saved nothing. Line by line it is a quarter. Claude Code and Codex answered 10 of 10 questions about it correctly, twice |
| The five tools take several servers too, and there is no sixth (2027-01-01) | An agent has nothing more to learn |
| The groups of an agent use 12 of its 16 places, and leave 4 of all 32 free (2027-01-01) | It can do something else while a hundred servers take their turns, and so can the others |
| `sudo` without a password, for a user that only TaskWarrant uses (2026-12-31) | A password would lie in the same vault as the key, and every script would see it |
| `untrust` stops the script where it runs (2026-12-31) | Whoever takes trust away doesn't want it to go on |
| A script that changes something runs once at a time on a target; one that reads as often as there is room (2026-12-31) | Two that pack the same files at once could destroy them. Reading many servers at once is what agents do most |
| An agent sees the output and the errors, also of a failed script, and never the code (2026-12-31) | It has to repair what it wrote. The code lies in the repository anyway |
| An agent gets 24 KiB of output and 8 KiB of errors (2026-12-31) | The models of Claude Code and Codex both saw all of it, and what was left out (tried). Claude Code warns above 10,000 tokens. The largest answer must also fit into one message, when each character takes six bytes |
| The tools name the command for the guide with its whole path (2026-12-31) | Without an installation `twarrant` is no command. Whoever started us knows that path |
| `twarrant help scripts` teaches an agent to write one (2026-12-31) | It works in every repository, and the tools name it |
| Every change of a script needs trust again (2026-12-31) | The protection is that somebody has read it |
| A few scripts come with TaskWarrant, as [files like any other](#the-library) (2026-12-31) | Nobody has to write the same study of a server again. Without special rights they can do nothing that your own can't |
| `check-server` reports a missing firewall, and no script sets one (2026-12-31) | Docker goes past `ufw`, a swarm needs ports of its own, and a second login doesn't notice a service that was cut off |
| The service is started by hand until the protected mode exists (2026-12-28) | An agent must not start it: it would run in the agent's process tree, with its environment |
| Each agent has a key; the same name is the same client (2026-12-28) | Agents can't be mixed up by mistake. Under one account, a key can't stop a program that looks for it |
| Jobs go on when their agent leaves (2026-12-28) | Otherwise each restart of an agent would throw work away |
| Without a service the tools stay and say so (2026-12-28) | An agent that runs for months survives a restart of the service |
| `lock` and `status` never need a sign-in; `status` shows only numbers (2026-12-28) | A lock only takes away, and an agent with a shell can ask for the status too |
| Everything of a service is in one folder, `~/.taskwarrant` (2026-12-28) | One place to look, to back up and to remove |
| [Sign-in](#sign-in) with a password and a second factor, in the terminal or on a page on this computer (2026-12-29) | The terminal also works over SSH, the page is easier at the desk |
| The second factor is on from the start and can be turned off (2026-12-29) | Easy for whoever wants that, but never by accident |
| TaskWarrant opens no port to other machines (2026-12-29) | A remote unlock goes through SSH, over a private network if needed. Both exist and are maintained by others |
| `twarrant audit` needs no sign-in (2026-12-29) | The file belongs to the operator's account; a password in front of it would only look like protection |
| The log keeps at least 90 days, and a full share stops that agent's jobs (2026-12-29) | Nobody can push out what was done, not even their own |
| Refusals are counted per hour (2026-12-29) | An agent decides how many there are |
| A log that can't be read stops the start (2026-12-29) | Beginning a new one by itself would hide that something is gone |
| The service starts locked, and an unlock is for agents chosen by name; `--all` takes those with a key at that moment (2026-12-29) | A key that an agent made for itself gives nothing, and is seen |
| Questions only in a terminal (2026-12-29) | Nobody leaves the password in a script by habit. It is no wall: a program can imitate a terminal |
| A password of at least 15 characters, no other rule (2026-12-29) | It alone protects the file |
| Wrong codes cause a pause, wrong passwords never do (2026-12-29) | Whoever causes the pause knows the password. Anybody could cause the other |
| Every change of the sign-in locks (2026-12-29) | What was given under the old one may have been given by somebody else |
| A QR code module of our own (2026-12-29) | About 250 lines and no package; compared with the library in npm for 212 texts |
| `src/cli/` is a folder with one file per command | Commands will grow; small modules are a standing rule |
| Repository rules are tests over the syntax tree, no linter (*default*) | No extra packages, and a rule can explain itself and prove that it bites |
| `node:test`, compiled with plain `tsc`, no bundler (*default*) | The packed files map one to one to the sources, which makes them reviewable |
| Contracts and fixtures are plain Markdown and JSON, checked by a runner that takes any executable (*default*) | A later Go version could be held to the same tests |

## Changes to the brief

| The brief says | Now |
| --- | --- |
| `src/cli.ts` | `src/cli/` |
| Tools `operations_list`, `jobs_plan`, … | the same with `twarrant_` in front |
| 30-minute operator idle lock | none |
| The page has HTTPS | plain HTTP on `localhost`: nothing leaves the computer, and a self-made certificate teaches to click warnings away. See [the page](#the-page) |
| Passkeys are checked by an established library | about 100 lines of our own over `node:crypto`, compared with that library: it brings a tree of packages into the process that holds the secrets |
| Unlock takes a password and a passkey, always in the browser | a password and a second factor, a code or a passkey, in the terminal or the browser; the operator may turn the second factor off. See [Sign-in](#sign-in) |
| `jobs_run` takes a plan and an idempotency key | it takes the plan only |
| Scripts ask a broker for each operation and never hold a secret; injection is an exception | [trusted scripts](#scripts-and-server-notes) get their secrets injected, and that is the normal way |
| Any script may run, in an isolated worker | only trusted ones run, and they are not shut in |
| A changed modification time ends the approval | only a changed checksum does |
| Eight-hour hard maximum for a session | the default; the operator may choose another end, or none |
| Compiled tests under `dist/tests/` | Node runs the TypeScript tests directly; only `src/` is compiled |

## Open decisions

The first two came from the [brief, section 6](project-brief.md#6-quantum-resistant-encryption-policy):

1. Settled on 2026-12-31: a hybrid key exchange (classical and post-quantum together) is
   required, with an [exception](#servers) for servers that wait for their upgrade.
2. Settled on 2026-12-31: signatures don't have to be post-quantum yet, so passkeys stay.

Before phase 2:

3. Settled on 2026-12-28: after a restart every agent waits until the operator unlocks,
   also one whose session has no end.
4. Settled on 2026-12-28: it doesn't matter who asked an agent. What the agent may do
   is what everybody who can ask it may do. Rights per colleague can come later.

Before the first live target:

5. Settled on 2026-12-28: one operator and one [local vault](#local-vault) first.
6. Settled on 2026-12-28: [two modes](#local-vault), simple and protected.
7. Settled on 2026-12-28, changed on 2026-12-31: [two levels](#scripts-and-server-notes) per target.

Open without a deadline: the licence (`private: true` until chosen).

## Sign-in

What a user sees is in the [contract](../contracts/v1/service.md#the-sign-in). Agreed with the
owner on 2026-12-29.

- **Two ways, one check.** `twarrant unlock` asks in the terminal, or on a [page](#the-page)
  that only this computer can reach. The service checks both the same way.
- **A password and a second factor.** The factor is a code from an authenticator app
  (TOTP), which works in both ways, or a passkey, on the page only. One of them has to stay.
- **The second factor is on from the start.** Turning it off takes a valid one, and
  `twarrant status` then says that it is off.
- **Recovery codes** are the way back in after a lost phone. So a passkey doesn't need a
  TOTP: a weaker way that always works would take away what the passkey adds.
- **From afar:** over SSH to the machine of the service, and through a private network
  such as WireGuard if there is no other way to it. No port of ours is ever open to
  other machines. The page isn't reached that way, the terminal is.

Behind it, tried on 2026-12-29 with Node 26.15.1 on Windows and 24.16.0 on Linux:

- **A sign-in is an object in the service, not a token.** It belongs to one connection and
  to one thing, so there is nothing to steal or to replay. At most one exists. A lock ends
  it, and a check that a lock overtook gives nothing.
- **Enter opens what was shown.** The service keeps its last offer, with the exact end, and
  `open` carries nothing. Names are told only after the sign-in.
- **No hash of the password.** The key from Argon2id opens the seal of the file, or it
  doesn't. Everything secret is inside, and what must be readable before is bound to it.
  The key of the vault can go into the same seal.
- **Argon2id with 128 MiB** takes 0.1 to 0.2 seconds, outside the event loop, so a lock isn't
  held up. The settings stand in the file and have limits: with absurd ones Linux killed
  the process.
- **One attempt at a time.** Two at once could use one code twice, or write an old state
  over a new one and bring back a recovery code. Attempts of connections that are gone
  are skipped, so a flood leaves no queue.
- **A code counts as used once that is on the disk.** A change is written at its very end,
  so an interruption costs nothing, not even the recovery code that began it.
- **Two clocks.** Codes go by the clock of the computer, as the phone does. The pause after
  wrong codes goes by the time that passes, and over a restart by the shorter of both.
- **A pause only for whoever knows the password.** One after wrong passwords would let any
  program shut the operator out.
- **Hide first, then ask.** What is typed between a question and the switch to hidden input
  was lost on Linux, and could be seen.
- **Damaged is not wrong and not missing.** A checksum tells it apart, or the operator would
  look for a password that was right, and anybody could set up anew.

**What it can't do:**

- The second factor guards the unlock, not the file. Who has a copy of the file and the
  password also has the secret of the codes, so the password has to be strong.
- In the [simple mode](#local-vault) a program of the same account can get around it: it can
  replace the file, or stop the service and wait in its place with the operator's key, and
  the real command hands it the password and a code. A false prompt does the same. A
  passkey is harder to trick: its answer names the address and answers one question.
- Both factors in one password manager are one factor.

### The page

Tried on 2026-12-29 in Chrome 159, Edge and Firefox 162; what it does is in the
[contract](../contracts/v1/service.md#the-page).

- **`localhost` belongs to every program on the computer.** A browser binds a passkey to the name
  and leaves out the port, so a page on another port gets a valid signature from it. What
  is signed holds the whole address, and that is compared.
- **`localhost` is two addresses,** `127.0.0.1` and `::1`. Both are held as long as the service runs,
  or there is no page: with one free, another program could take it, and browsers went there.
- **In WSL another port.** A program there can take a port that a program on Windows has, and
  neither gets an error.
- **A link that works once says which terminal it is** (owner, 2026-12-30). The key in it stands behind
  the `#`, which a browser never sends along, and the page takes it out of the address at once. It
  gives a ticket that only this page has. So nobody gets in between, and a wrong key
  disturbs nobody.
- **Two words, to compare for an unlock and to type for a change** (owner, 2026-12-30). Any program can begin a
  sign-in of its own and open that page for you. Its words are not in your terminal. For an unlock only
  you can notice that: typing something each time was too much work, and the owner knows when they
  unlock. A new password or second factor could lock you out, and is rare. So there the page asks for the
  words and never shows them, and the service compares them before it looks at the password.
- **The page signs in and nothing else.** An agent may be able to steer the browser, so what opens
  is shown and confirmed in the terminal.
- **A new passkey proves itself first,** in the same page, and is written after that.
- **The ids of the passkeys can be read by whoever has the link.** They are random. If the page got them
  only after the password, it would say whether that was right.
- **No counter against copies:** synced passkeys always send zero, and each question counts once.
- **The file has version 2 only while there is a passkey,** and the audit log version 3 only once there was
  something about one. So whoever never had a passkey can go back to an older TaskWarrant.
- **The name can be seen and changed, or Bitwarden never offers to save the password.** It skips fields
  that are hidden or read-only, and saves nothing without a name (its source, read on 2026-12-30).
- **A page may close only a tab that showed nothing before,** also in Firefox (tried on 2026-12-30).
- **Bitwarden's own passkeys work** on `localhost`, tried on Firefox. With the password in it too, both
  factors are in one place, see above.

**A web page that you develop** on `https://localhost` can demand HTTPS for that name. In the three
browsers that did not stop our page. If yours refuses to load it, delete what it keeps for
`localhost`.

## Local vault

What the first usable version has (owner, 2026-12-28): **one vault on the machine
where the agents run**, no sync, no server. The operator puts the secrets in, the
agents on this machine use them through warrants and never see them. For many
users this is all they ever need, so nothing in it may depend on sharing.

- **[Backup](#backup) is optional** and off until switched on. A backup is encrypted, and its
  key is never kept beside it. Restoring an old one brings back old secrets, so
  the operator is shown what would change or go.
- **Sharing is optional too:** [shared vaults](#shared-vaults) are a later adapter
  behind the same port.
- **The hard part is the shared machine.** Programs under one account are not
  separated: an agent the operator starts can read and change whatever the operator
  can, the service's files and program included. So there are two modes, chosen
  once at setup, with the same code (owner, 2026-12-28). Agents always run under the
  operator's own account; only the service may get another.

| | Simple | Protected (recommended) |
| --- | --- | --- |
| Setup | nothing extra | one command, confirmed once as administrator |
| Vault | encrypted, opened with the operator's password | the same, and in files the operator's account can't read |
| Holds against | secrets in chats, logs, Git and files an agent reads | also an agent that was tricked into attacking the vault, or a script while it runs |
| Doesn't hold against | a program of the same account that sets out to get them | an administrator |

  `twarrant status` always names the mode. In both, an unlock takes the password and the
  second factor. Only in the protected mode is there no [way around](#sign-in) them. **Not tried
  yet:** whether Windows can run the service under a built-in account through a
  scheduled task, without extra software. Phase 5 begins with that. It was meant to come before the first real secret, but
  its result changes nothing in the vault (owner, 2026-12-31).

### Servers

What a user sees is in the [contract](../contracts/v1/service.md#servers). Built on 2026-12-31. Behind it:

- **The vault is one file,** encrypted with AES-256-GCM, under its own checksum in the folder `vault`. Its random key and that checksum are in the
  [seal of the sign-in](#sign-in). So it takes the password to read it, an old copy that is put back counts for nothing, and a new password needs no new vault.
- **It is open only in the memory of the service,** from the unlock to the lock or the end of the session. Every change reads it from the file again, with the
  sign-in for it, so changing something opens nothing.
- **A change writes the new file, then the seal, then deletes the old one.** Wherever it stops, the state before or the one after counts.
- **A vault that can't be read opens nothing.** It is never taken for an empty one, or adding one server would silently throw the others away.
- **The key of a login never reaches a script.** For each run the service answers in the way of `ssh-agent`: it names the public key and signs, nothing else. On Linux
  that is a socket in the folder of the run, on Windows a port of this computer that wants a random word from there. The `ssh-agent` of the system can't be used: on Linux
  it hides from the guard that ends everything.
- **`ssh` gets settings of its own** for one server: address, user, identity, key exchange, no question, no other key. They stand in a file, never on a command line.
- **Trying a login goes the way of a script,** with a fixed one. So if it works, scripts get in too. The command can try for ten minutes after a change, without
  another sign-in, because somebody has to put the key on the server first.
- **`servers add` looks before the sign-in,** with `ssh-keyscan`, and compares with the `known_hosts` of the operator. It gives nothing away and can take its time.
- **With `sudo`, `timeout` stands behind it** in the guide. In front it worked as well where it was tried (Debian 13), but there it has to end a program of another user.
- **A stop here doesn't reach the server** when the command there prints nothing. So a job that was stopped says `may_still_run` when its script logs in.

### Backup

What a user sees is in the [contract](../contracts/v1/service.md#backup), and the file in [its own](../contracts/v1/backup.md). Built on 2027-01-01. Behind it:

- **The service lays a copy ready, and the command carries it.** After a change the service writes the encrypted copy into `outbox` in its own folder, under the checksum of the vault that it belongs to.
  The command puts it into the operator's folder as the very last thing. A folder in a cloud or on a network can hang for 20 seconds, and the calls of Node for files share four threads with the password check.
- **The next unlock makes up for what is missing:** a copy that isn't ready is made again, with the same number, and one that isn't in the folder is carried there.
- **The folder, the recovery key and the number are in the vault.** In a readable file another program could send the copies elsewhere unseen. The key has to be there, because every change is encrypted with it; the copy itself has neither.
- **Numbers decide which copy is the newest, never times.** A clock can be wrong. A restore begins a new name for its copies, so two computers that came from the same backup never remove each other's.
- **A number that is there with another state stops the copy.** The first line of each has a mark of the vault it was made of. So a folder of the service that came back from a snapshot doesn't write over what is newer.
- **Only files of our exact form of name are removed,** of the same vault, with a lower number, and after the new one was read back. It is the only place where we delete outside of our folder.
- **A restore goes through `inbox`.** The command puts the file there, the service decrypts it, says what is different, and keeps it in memory until the answer. So the file can't be exchanged after it was shown.
- **The vault stays in its first version** until something needs the second: an end or a backup. Until then an older TaskWarrant can read it.

## Shared vaults

Optional, and later than the [local vault](#local-vault). The owner's direction (2026-12-28): several machines share the same credentials
without a central server, along the lines of a simple blockchain that can be
changed, and as flexible as possible. Nothing is built yet. This is the proposal.

**Flexible at the edges, fixed in the middle.** Where a secret lives, how changes
travel and who may make them can each be exchanged. How a change is checked can't.

### What can be exchanged

- **Where a secret comes from**, chosen per secret behind one port:
  - *shared*: an encrypted copy on each machine that needs it, as described below;
  - *referred to*: it stays in OpenBao, a cloud's secret manager or the system's
    key store, and only its name is known here;
  - *made on demand*: a credential that lives for minutes, so there is nothing to
    share. The best kind wherever a target supports it.
- **How changes travel.** They are signed and the values encrypted, so the way
  between machines needs no trust: a shared folder, Git, HTTPS, a USB stick. It
  can still hold changes back, see "cut off" below.
- **Who may write.** An operator's key can let another key write, for named secrets
  and until an end: a colleague, a second device, a service that renews
  certificates. That is a warrant again. Never an agent.
- **Which vault.** Many small vaults, for example one per customer or environment.
  A machine joins those it needs and doesn't learn what else exists.

### How shared secrets work

| Part | Holds | When a secret changes |
| --- | --- | --- |
| history, on every machine of that vault | "secret X is now version 4, ends on this date, is for machines A and B", permissions to write, revocations | a new entry replaces the older one |
| values, only on the machines named | the secret, encrypted for each of those machines | the new value arrives, the old one is deleted |

- **One chain per writer, not one for all.** Each entry is signed and contains the
  hash of that writer's previous one. Two devices can then work offline at the same
  time; one common chain would split.
- **Two changes to one secret at the same time:** both are kept and the operator
  chooses. Picking the later one would trust a clock. A revocation always wins.
- **The old and new version may overlap** until a date, so a change needs no
  downtime.
- **The history can be shortened:** an operator's key signs the current state, and
  older entries may go. Otherwise names of old systems would stay for ever.
- **The format names its algorithms,** so they can be replaced. A machine accepts
  only those on its own list, never whatever an entry asks for.

### What stays fixed

- A secret's value is never in the history, which is copied widely and kept long.
- Every secret has an end, a date or `never`; leaving it out is refused. The
  operator is told before the date.
- Removing a machine means changing the secrets it had: it may have kept them.
- A machine that was **cut off** doesn't know what it missed. Each vault sets how
  long it may work without news; "without a limit" has to be written out.
- No cryptography of our own: an established format and signature scheme, chosen
  together with open decisions 1 and 2.

### In which order

Each step is useful alone, and a later one doesn't change an earlier one:

1. The port with the [local vault](#local-vault) as its first adapter, then its
   backup. Whether an existing product such as OpenBao can do the storing is
   compared first.
2. Shared secrets with one writer and one way to travel. Entries already name
   their vault and writer, so more can follow without a new format.
3. More writers, more ways, shortening.

Several writers cost the most: conflicts, permissions and their revocation have to
be right. If one operator with one device is enough, step 3 can wait for ever.

## Scripts and server notes

**Trusted scripts are what agents run, and nothing else runs** (owner, 2026-12-31). TaskWarrant injects the
secrets they need. It replaces two ideas: scripts of any kind in a closed box that ask for each
operation, and a growing set of operations of our own. The last of these, a made-up disk report, went with the first scripts of agents.

1. **An agent writes a script.** Its first lines say what it is for, which secrets and arguments it takes, and
   whether it changes anything. Nobody writes a second file.
2. **The operator trusts it once,** in the terminal, after reading it, or what changed since the last time.
3. **An agent asks for it on a target.** The warrant and the checksum are checked, the secrets of that target are
   injected, and the agent gets the output.

- **The checksum decides, over every file of the script.** One changed byte needs trust again, whoever changed it.
  The time of the last change is only shown: Git sets a new one at each clone.
- **What runs is our own copy,** the one that was trusted, never the file in the repository.
- **One script, many servers.** It names a secret such as `DB_PASSWORD`, and gets the one of the target it runs on.
- **Arguments can't be free text.** The script declares what each may be, and that is checked before it
  starts. So nobody can pass it code, a path or an option. A name can still be that of a command or a computer nearby, so a
  script must not run one or send something there.

The scripts live in a **repository of their own**, as the
[brief](project-brief.md#2-scope-and-decisions) also asks: server statistics,
diagnosis, nginx logs, Docker, MySQL, PostgreSQL and more. Beside them, one
overview per server, such as "Docker Swarm, runs these services".

- **Private, and without secrets.** The notes are a map of the infrastructure. A
  script names a target such as `web-01`; its address and login stay with the
  service.
- **Notes are information, never permission.** Whoever can edit them can mislead an
  agent, but not widen a warrant.
- **The first script studies a server** and only reads. An agent writes the overview from it, and then
  the scripts that this server needs. It must leave out passwords, which Docker settings and
  configuration files often hold.

The operator gives an agent a **level per target** (owner, 2026-12-28). So far `twarrant unlock --read-only`
is the first level, for all of them; choosing by server comes with [plan 3 of phase 4](roadmap.md#plans). What really holds is the user on the server: the same server can be there twice, once with a user without `sudo`. Both work while the operator is away:

| Level | The agent can run | Meant for |
| --- | --- | --- |
| look | trusted scripts that say that they only read | every server |
| operate | also trusted scripts that change something | where agents manage a server alone |

A third one, **full**, for any command on new and test servers, is no longer planned. It can come if it is missed.

How a script says all that is the [contract](../contracts/v1/scripts.md). Behind it, since 2026-12-31:

- **The seal of the sign-in holds the checksum of the list, the list those of the scripts.** So whoever trusts a
  script needs the password and the second factor, and an old list that is put back counts for nothing.
- **Each copy lies under its checksum,** and is compared with it when it is read. First the copies are written, then the
  list, then the seal: whenever it stops, the state before or the one after counts.
- **First somebody reads, then they sign in.** A sign-in ends after ten minutes, and reading must not be in a hurry. The
  service is told which version was compared, and refuses if another one counts.
- **The service reads a script itself,** and believes nothing that the command says about it.
- **What it may do stands right above the question,** because the beginning of a long script is out of sight there.
- **Line ends of Windows count as ours.** Git for Windows makes them at a clone, and Bash on Linux fails on them.
- **A sign-in file gets version 3, and the log version 4, with the first script that is trusted,** so whoever never trusted one can go back.

### The library

Four scripts come with TaskWarrant, in [`library/`](../library). Built on 2027-01-01:

- **They are scripts like any other.** Nothing in the program knows their names but the page for agents, `twarrant help servers`. None is trusted by itself, and after an
  update the version that was trusted goes on running until somebody has read the new one.
- **One belongs there only if almost every server needs it.** The rest is for the repository of the operator.
- **`library/<name>.sh` runs here, `library/server/` there.** The part for the server goes over the connection and is never stored there. It is for plain `sh`, because Alpine has no Bash.
- **A change that could cut off the login takes itself back.** The server makes it, prints `PROVE IT`, and waits up to 60 seconds for `keep`. Our side logs in a second time, and also asks without a key
  what the server would take, because right after a reload the old settings may still answer. A stop, a lock or a lost network all look the same to the server: no `keep`. A timer that undoes it
  would do that too, but could stay behind.
- **`sshd -T -C user=…` is asked what counts for somebody.** The first value counts there, so ours stands in `00-taskwarrant.conf`, before that of cloud-init, or at the top of the main file.
  Only for a `Match` on a place, such as an address, the files are read, with all that they include: nobody can ask `sshd` about every address. `secure-logins` then changes nothing.
- **Only who can repair the server counts as another way in:** root, or all rights with `sudo` or `doas` that they can use, and a key that gives them a shell. A key for one command is none.
- **Settings alone are not taken for done.** Updates are on when what starts them runs too, and a check that fails is `NOT SEEN`, never `OK`.
- **`undo` brings back what was noted before the change,** also of each timer and service, and changes nothing where it can't tell which lines are ours.
- **What may hold a password is not read:** environment, command lines, labels, lines of cron jobs, settings. `netstat` of Alpine shows a piece of the command line, so the name of a program comes from `/proc`.

### How a script runs

What a script gets, and when it ends, is in the [contract](../contracts/v1/scripts.md#running). Behind it, since 2026-12-31:

- **Ending everything takes the help of the system,** because a program that was started outlives the one that started it. On
  Windows a helper in PowerShell puts itself and the script into a job object, which Windows ends with it. On Linux
  everything carries a mark in its environment, and a guard beside the script ends all that has it.
- **The helper uses no command of a PowerShell module.** For the first one PowerShell searches all modules of the computer, in each run again,
  because its list of them lies in the profile. With many modules that took minutes.
- **What Linux can't promise.** The guard has to find each process, and no more than that is possible without rights of its own. One that hides its
  environment, as `ssh-agent` does, is told but not ended, because it may be the operator's. One that ends and starts itself again without a pause can be missed. A
  namespace or a control group would hold them all, but not every computer lets a user make one. That is for phase 5.
- **On Windows `/tmp` is shared** by all programs of Git for Windows that run at the same time, the operator's too, and the first of them decides where it is. So a
  small helper starts before each script, in the operator's temporary folder, and stays as long. Otherwise `/tmp` was the folder of a run, and gone with it.
- **Both also watch the service,** so a script ends when the service is killed.
- **Without them nothing starts.** The guard proves first that it can find a mark, and the helper that it is in its job. A computer that forbids
  PowerShell to load code can't run scripts, and neither can macOS yet.
- **The environment is made from nothing.** Windows puts the folders of the operator back when they are missing, so they are set to those of the run.
- **Node gets an empty `package.json` beside the script,** or it would take its settings from a folder above.
- **`HOME` alone doesn't keep `ssh` from the operator's keys on Linux:** it asks the system for the home. So other programs with the same names
  stand before it and give it settings of this run. Git for Windows keeps logins in Windows, so it is told to use no store.
- **Secrets are found in the text as a reader would understand it,** with the codes of JSON and of web addresses resolved, instead of guessing
  how each program writes them.
- **Secrets are hidden before the output is shortened,** or half of one could stay at the cut. Where a script was stopped,
  the beginning of a secret at the very end is hidden too, from 8 characters on: with fewer, whoever chooses what is printed could
  try letter after letter, and see which one is hidden.
- **A folder that a killed service left behind** is removed by the next run.

**What it can't do.** There is no guarantee that a secret never leaks:

- **A script gets the secret itself,** so it can print it or send it away. The operator's reading is what
  stands against that. Known secrets are hidden in the output, which catches accidents, but not a value
  that was changed first.
- **That a script only reads is its own claim,** and the operator's reading confirms it. An account with few rights
  on the server is what enforces it.
- **A trusted script is not shut in.** It can do what its account can. The box was there for scripts that nobody
  had read.
- **Programs it calls,** such as `ssh` or `python`, are not in the checksum.
- **In the [simple mode](#local-vault)** another program of the same account can read the environment of a script
  while it runs, or change a program that it calls. The protected mode is meant to end that too: there scripts run
  under the account of the service.

## Telegram

Wanted as a way to get notices and to control sessions from anywhere. It needs
no package, only HTTPS requests, and no open port: the bot asks Telegram for new
messages. It does add a company that must be reachable and trusted.

Telegram encrypts bot chats only between each side and its servers, not from end
to end ([FAQ](https://telegram.org/faq), read 2026-12-28). So whoever controls
Telegram, the operator's account or the bot's token can read the chat and write
in it. An agent on a desktop where Telegram is signed in can do so too. From
that follows, confirmed by the owner on 2026-12-28:

| Action | Over Telegram | Why |
| --- | --- | --- |
| notices: a secret ends soon, a session was opened, a job failed | yes, without names of targets or secrets | useful, and little is lost if read |
| lock | yes, at once | a forged lock only stops work |
| unlock | the request only; it takes effect after a [sign-in](#sign-in), which never goes through Telegram | a forged unlock would give away everything |
| secrets, passwords, codes | never | they would stay in the chat |

The bot's token is a secret like any other. The module that talks to Telegram
runs as a process of its own, so the service that decides needs no network.
