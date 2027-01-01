# Jobs, contract v1

How a client finds, plans, runs, watches and cancels a [trusted script](scripts.md). Any implementation
must pass the cases in [`tests/fixtures/v1/jobs.json`](../../tests/fixtures/v1/jobs.json)
([how they are matched](#fixture-format)).

## Calls

Each call takes one object. All fields are required, except `after`, and no other field is accepted.

| Call | Input | Answers besides `invalid`, `locked` and `unavailable` |
| --- | --- | --- |
| `scripts` | `{}`, or `after`, a name | `ok` with `scripts` and `next` |
| `plan` | a [request](#request), for one server or [several](#several-servers) | `planned`, `denied` |
| `run` | `plan_id` | a [job](#job) or a [group](#several-servers), `denied`, `not_found`, `busy`, `outdated`, `unknown` |
| `status` | `job_id`; or `group_id`; or `group_id` and `target` | a job, or a group, or one server of it, `not_found` |
| `cancel` | `job_id`, or `group_id` | a job or a group, `not_found`, `unknown` |

Every answer is an object with a `status`.

| `status` | Means | Other fields |
| --- | --- | --- |
| `ok` | what this client may run now | [`servers`, `scripts`](#the-list), `next` |
| `planned` | nothing has happened yet, and nothing is granted | `plan_id`, `expires_at`; for several servers also `servers`, their number |
| `invalid` | the input is malformed | `problems`: a list of `path` and `expected` |
| `locked` | no session is open | |
| `denied` | not allowed; never says why | for several servers `targets`: those of them that are not open |
| `not_found` | the id doesn't exist, has expired, or belongs to another client or an earlier session: never says which | |
| `busy` | too many jobs run, of this client or in all; or five groups of this client have not ended; or this script, which changes something, runs on this target already, for whomever | |
| `outdated` | another version of the script is trusted by now than the one that was planned. Plan again | |
| `unavailable` | nothing was done | `reason`, see [below](#a-service-that-cant-be-reached) |
| `unknown` | the connection was lost after asking: it may have been done | |

- **`plan`** decides [as below](#decision), and remembers the version that is trusted then.
- **`run`** decides again. The first `run` of a plan starts one job. Every later one
  returns that same job, so a retry is always safe. To run something again, plan
  again. After `busy`, `denied` or `unavailable` the plan can be tried again until
  `expires_at`, ten minutes after it was made.
- **`status`** may wait for the job to end before it answers.
- **A lock** ends all jobs. Their ids are `not_found` in every later session.
- **At once:** 16 jobs of one client, and 32 in all. One of a script that only reads may run as often as there is
  room, also on one target. One that changes something runs once at a time on each target. **A job with `may_still_run` holds no place any more,** so the next one can meet what it left behind.
- Ids are 1 to 64 characters `A`–`Z`, `a`–`z`, `0`–`9`, `_`, `-`. They grant
  nothing. Times are UTC, ISO 8601 with exactly three decimals and `Z`.

## The list

`servers` names all that are open for this client, and `scripts` every script that it may run now, in the order of the names. It is always what is trusted at this moment.

| Field | |
| --- | --- |
| `script` | its name |
| `version` | the first 12 characters of its checksum, as `twarrant scripts` shows it |
| `about`, `minutes`, `secrets` | as in its [first lines](scripts.md#the-first-lines). Of the secrets only the names |
| `changes` | what it changes, or null: it says that it only reads |
| `login` | `ssh` if it logs in to the target, or null |
| `arguments` | an object with the kind of each argument, in the words of the script: `{ "limit": "number 1 100" }` |
| `targets` | the [servers](service.md#servers) where it may run now: those that have all its secrets, and a login if it wants one. `all`: every one of `servers`. An empty list: the operator has to add something first |

One answer has up to 50 scripts, and fewer when they say much of themselves. `next` is null at the end. Otherwise it is a name:
`after` with that name gives what follows. Its code and its place are never in an answer.

## Request

```json
{ "script": "disk-report", "target": "web-01", "arguments": { "limit": 80 } }
```

| Field | Rule |
| --- | --- |
| `script` | a name [as in its first lines](scripts.md#the-first-lines) |
| `target` | 1 to 63 characters `a`–`z`, `0`–`9`, `.`, `-`; the first and last are a letter or digit |
| `targets` | instead of `target`: `all`, which means those that the list shows for this script at that moment, or 1 to 200 different names |
| `arguments` | exactly those of the script, each of its [kind](scripts.md#the-first-lines). A `number` is a number, the others are texts |

## Decision

What a client may do comes from an [unlock](service.md#unlocking). The first question answered with no decides:

| Step | Question | If not |
| ---: | --- | --- |
| 1 | Is the request well-formed? `arguments` only has to be an object here | `invalid` |
| 2 | Is the session open, and is now before its end? | `locked` |
| 3 | Does the unlock cover a script of this name for this client? | `denied` |
| 4 | Is one trusted now? | `denied` |
| 5 | Does it only read, or may this client also run what changes something? | `denied` |
| 6 | Are the arguments those of the script? | `invalid` |
| 7 | Is the target covered? | `denied` |

- **For several servers** each one is decided like that. If one of them is not allowed, nothing is planned. Then comes one more question: does the script only read? If not, the answer is `invalid`, because one that changes
  something takes one server for each plan.
- Nothing starts before the last yes.
- **`denied` never says why.** An unknown target, an unknown script and a forbidden one get the same answer.
- **`invalid`** says which field is wrong and what is expected. It never repeats what was sent.
- At the exact time of an end the permission is already over.

## A service that can't be reached


An agent may be a process apart from the [service](service.md). Then these answers are
possible too:

| `reason` | Means |
| --- | --- |
| `not_running` | no service answers |
| `not_accepted` | this client has no key that the service knows, or something else answers there |
| `version` | the agent's side and the service are of different versions: restart both |
| `too_many` | too many calls or connections of this client: wait a few seconds |
| `not_recorded` | only for `run`: the service can't keep a [record](audit.md) of the job, so it didn't start it: the disk is full, or this client has used up its share of the log |

After `unknown` the same call again tells what happened, if it gives a job. Any other
answer settles nothing about the first call, `unavailable` included: it only says that
the second one did nothing. Then only the operator can find out. A client that comes back finds its plans and jobs as long as the session is the same.

## Job

`job_id`, `script`, `version`, `target`, `status`, and once it has ended also these:

| Field | |
| --- | --- |
| `exit_code` | that of the script, or null: it never began, or it was ended from outside |
| `output`, `errors` | what it [printed](scripts.md#running), its secrets replaced by their names |
| `may_still_run` | true: something that it started may still be at work. The operator sees that too. Also true for one with a `login` that was stopped: what it started on the server may go on there |
| `code` | only with `failed`: why |

| `status` | Means | Can become |
| --- | --- | --- |
| `running` | it was started | any other |
| `cancelling` | told to stop, not ended yet | `cancelled`, or `failed` when its minutes were over |
| `succeeded` | it ended by itself with exit code 0 | |
| `failed` | see `code` | |
| `cancelled` | ended by the client, a lock, the end of the permission, or because nobody trusts it any more | |

| `code` | Means |
| --- | --- |
| `exit_code` | it ended by itself with another exit code than 0 |
| `timed_out` | its minutes were over |
| `too_much_output` | it printed more than 1 MiB |
| `no_secret`, `no_login`, `no_program`, `no_folder`, `no_stop`, `copy_damaged` | it never began: a secret is missing or the way into the target, its language isn't installed, there is no place for its files, nothing could end it for certain, or our copy is not the one that was trusted. For the operator |
| `internal` | a mistake of ours |

- **A job ends when nothing of it runs any more.** One that is told to stop has five seconds for that. After that it has ended all the same,
  with `may_still_run`, and its place is still taken until it is back.
- The first `run` of a plan always answers `running`, and `cancel` on a running job
  `cancelling`; what follows is read with `status`. The first final state stays.
  `cancel` on a finished job changes nothing and returns it.
- **A job ends with the version it began with,** also when another one is trusted meanwhile.

## Several servers

One script that only reads, on up to 200 servers. Each of them is a [job](#job) of its own, with its own decision, its own minutes and its own entry in the log. `run` answers with the group:

| Field | |
| --- | --- |
| `status` | `running`, `cancelling`, and `ended` once nothing of it runs or waits any more |
| `group_id` | the id of its plan |
| `script`, `version`, `servers` | the last one is their number |
| `ended`, `running`, `waiting` | how many, as long as it has not ended |
| `results` | once it has ended: how, as `status`, `code`, `exit_code` and `may_still_run` of a job, with `on` |
| `output`, `errors` | once it has ended: what they printed, as a list of `text` with `on` |
| `shortened` | once it has ended: some lines are missing |

- **`on`** says which servers: `"all"`, a list of names, or `{ "all_but": […] }` when that is shorter.
- **Lines that are the same are there once,** those of most servers first. An indented line belongs to the one above it, and both count as one. Empty lines are left out.
- **Together they have the room of one job,** 32 KiB, of which the output gets at most 24, the names included. It is shared evenly among the servers, and what one doesn't need goes to the others. If even one line for each is too much, some servers are missing. Of each server at most 500 lines count.
- **Everything that one of them printed,** in its order, comes with `target` beside `group_id`, also while others still run. Where nothing has begun, the `status` there is `waiting` or `skipped`.
- **They take turns.** The groups of one client use at most 12 of its 16 places. Whenever one is free, the next server begins. Of the 32 places in all they leave 4.
- **One that fails doesn't stop the others.**
- **`skipped`:** nothing was done there. `reason` is `cancelled`; `denied`, when it was not allowed any more at its turn; `busy`, when an older version of the script was still changing something there; `outdated`, when another version was trusted by then; or `not_recorded`. The last two hold for all that still wait.
- **A lock** ends a group like a job, and `cancel` stops what runs and skips the rest.
- The last five groups of a client can be read. One that has not ended is never forgotten.

## Demo environment

The cases need the servers `db-01` and `web-01`, both without an address and with some value for `DB_PASSWORD`; the four scripts in
[`tests/fixtures/v1/scripts`](../../tests/fixtures/v1/scripts/disk-report.sh), trusted; and an unlock for all of them.
`twarrant mcp --environment demo` has made-up scripts that say the same of themselves, and give the same answers without running anything.

## Fixture format

Each case starts with a client that has done nothing yet, in the [demo environment](#demo-environment), and runs its `steps` in order.

- A step makes one `call` with `input`. `until: true` repeats it until the answer
  matches, for at most five seconds.
- `expect` holds the whole answer. JSON is compared as values. With `partial: true`
  it holds only the fields named.
- `save` keeps a field of the answer under a name. `{ "$saved": "name" }` stands for
  that value, in `input` and in `expect`.
- `{ "$rule": "id" }` matches any id, `{ "$rule": "time" }` any time and
  `{ "$rule": "any" }` any value.
- `never` is a list of texts that must not appear in any answer of the case.
