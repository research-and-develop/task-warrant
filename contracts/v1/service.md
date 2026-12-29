# The service, contract v1

`twarrantd` decides, runs the jobs and keeps what belongs to them, for all agents of one
account on one machine. Any implementation must pass
[`tests/fixtures/v1/twarrantd.json`](../../tests/fixtures/v1/twarrantd.json), written like
the [fixture of `twarrant`](cli.md#fixture-format), and
[`tests/integration/service.contract.test.ts`](../../tests/integration/service.contract.test.ts).

## Running it

`twarrantd --environment demo [--data <folder>]` serves until Ctrl+C, a polite kill or
the end of its terminal. Then it locks, waits for the jobs, and exits with code 0. `demo`
is the only environment so far, and it must be named. The [exit codes](cli.md#exit-codes)
and rules for [output](cli.md#output) are those of `twarrant`.

- **One service per folder.** A second one exits with 1 and changes nothing. After a
  crash or a kill it can simply be started again.
- **Only the [audit log](audit.md) survives a restart:** plans, jobs and the session are gone. The demo opens a
  new session of eight hours, for every agent that has a key at that moment. After
  `twarrant lock` only a restart opens it again.
- **Folder:** `.taskwarrant` in the user's home, or the one that `--data` names. It must
  belong to the user alone. Linux refuses any other mode than 700; on Windows, choose a
  folder where nobody else has access. Windows and WSL are two systems, so a service in
  one is not seen or locked from the other.

## Agents

`twarrant clients` works on the folder, with or without a service:

| Command | Does | Exit code 1 when |
| --- | --- | --- |
| `clients add <name>` | makes a key | the name has one: it is never replaced |
| `clients remove <name>` | deletes the key. The next call of that agent fails; its jobs go on to their own end | there is none |
| `clients list` | one name per line, in order | |

A name has 1 to 32 characters `a`–`z`, `0`–`9` and `-`, and doesn't start with `-`. All
processes with the same name are one client: they see the same plans and jobs, also after
the key was made anew. At most 16 of them can be connected.

**A key separates agents that don't look for the others' keys.** Every program that runs
under the same account can read all keys in the folder.

## The operator

| Command | Prints | Exit code 1 when |
| --- | --- | --- |
| `twarrant status` | `session` with `open` and its end, or `locked`; how many `agents` are connected; how many `jobs` are running; more lines only for what needs attention | no service answers |
| `twarrant lock` | `locked`. From then on nothing starts, and every job was told to stop. It waits for that at most about five seconds. Jobs that did not confirm it are counted on stderr | none is running, or it is **not** certain that it is locked. stderr says which |

Neither needs a sign-in: one shows no names, the other only takes away. `lock` keeps
trying for 30 seconds when there is a service that doesn't answer, and no other command
can use up its turn. Both understand services of
other versions.
