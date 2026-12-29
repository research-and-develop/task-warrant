# Jobs, contract v1

How a client plans, runs, watches and cancels an operation. Any implementation
must pass the cases in [`tests/fixtures/v1/jobs.json`](../../tests/fixtures/v1/jobs.json)
([how they are matched](#fixture-format)).

## Calls

Each call takes one object. All fields are required and no other field is accepted.

| Call | Input | Answers besides `invalid`, `locked` and `unavailable` |
| --- | --- | --- |
| `operations` | `{}` | `ok` with `operations` |
| `plan` | a request such as that of [`host.disk_usage`](host.disk_usage.md#request) | `planned`, `denied` |
| `run` | `plan_id` | a [job](#job), `denied`, `not_found`, `busy`, `unknown` |
| `status` | `job_id` | a job, `not_found` |
| `cancel` | `job_id` | a job, `not_found`, `unknown` |

Every answer is an object with a `status`.

| `status` | Means | Other fields |
| --- | --- | --- |
| `ok` | what this client may do now | `operations`: a list of `operation`, `targets`, `allowed_arguments`, `arguments_schema` (JSON Schema) |
| `planned` | nothing has happened yet, and nothing is granted | `plan_id`, `expires_at` |
| `invalid` | the input is malformed | `problems`: a list of `path` and `expected` |
| `locked` | no session is open | |
| `denied` | not allowed; never says why | |
| `not_found` | the id doesn't exist, has expired, or belongs to another client or an earlier session: never says which | |
| `busy` | this client already runs as many jobs as it may | |
| `unavailable` | nothing was done | `reason`, see [below](#a-service-that-cant-be-reached) |
| `unknown` | the connection was lost after asking: it may have been done | |

- **`plan`** decides as the [operation's contract](host.disk_usage.md#decision) says.
- **`run`** decides again. The first `run` of a plan starts one job. Every later one
  returns that same job, so a retry is always safe. To run something again, plan
  again. After `busy`, `denied` or `unavailable` the plan can be tried again until
  `expires_at`.
- **`status`** may wait for the job to end before it answers.
- **A lock** ends all jobs. Their ids are `not_found` in every later session.
- Ids are 1 to 64 characters `A`–`Z`, `a`–`z`, `0`–`9`, `_`, `-`. They grant
  nothing. Times are UTC, ISO 8601 with exactly three decimals and `Z`.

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

`job_id`, `operation`, `target`, `status`, and for some states one more field:

| `status` | Means | Other fields | Can become |
| --- | --- | --- | --- |
| `running` | the target was asked | | any other |
| `cancelling` | told to stop, not confirmed yet | | `cancelled` |
| `succeeded` | the answer was checked | `result`, as the operation's contract says | |
| `failed` | there is no result | `code` | |
| `cancelled` | ended by the client or because the permission ended; we no longer wait for the target | | |

`code` is `target_failed` (no answer, or one that breaks the contract) or
`timed_out`. The target's own error is never passed on.

A target that is told to stop has five seconds to confirm it. After that the job is
`cancelled` all the same, and after `timed_out` nobody waits either. **Both can mean
that something still runs on the target;** the operator sees which jobs did not
confirm. Such a job still counts as running when the next one is started.

The first `run` of a plan always answers `running`, and `cancel` on a running job
`cancelling`; what follows is read with `status`. The first final state stays. A result that arrives after `cancelling` is dropped.
`cancel` on a finished job changes nothing and returns it.

## Demo environment

Synthetic. Every client may ask `host.disk_usage` for the mount `/` of these targets,
with at most four jobs at once:

| Target | Does |
| --- | --- |
| `web-01` | answers at once with fixed sizes and the current time |
| `slow-01` | answers nothing until it is told to stop |
| `broken-01` | fails with an error that contains a made-up password |

## Fixture format

Each case starts with a client that has done nothing yet, in the demo environment, and runs its `steps` in order.

- A step makes one `call` with `input`. `until: true` repeats it until the answer
  matches, for at most five seconds.
- `expect` holds the whole answer. JSON is compared as values. With `partial: true`
  it holds only the fields named.
- `save` keeps a field of the answer under a name. `{ "$saved": "name" }` stands for
  that value, in `input` and in `expect`.
- `{ "$rule": "id" }` matches any id, `{ "$rule": "time" }` any time and
  `{ "$rule": "any" }` any value.
- `never` is a list of texts that must not appear in any answer of the case.
