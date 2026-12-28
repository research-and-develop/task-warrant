# Operation `host.disk_usage`, contract v1

How full one file system of one target is. Read-only. Any implementation must
pass the cases in
[`tests/fixtures/v1/host.disk_usage.json`](../../tests/fixtures/v1/host.disk_usage.json)
([how they are matched](#fixture-format)).

## Request

```json
{ "operation": "host.disk_usage", "target": "web-01", "arguments": { "mount": "/" } }
```

Every field is required and no other field is accepted. Lengths count Unicode
code points.

| Field | Rule |
| --- | --- |
| `operation` | 1 to 64 characters: two or more names joined by `.`; a name starts with `a`–`z` and goes on with `a`–`z`, `0`–`9`, `_` |
| `target` | 1 to 63 characters `a`–`z`, `0`–`9`, `.`, `-`; the first and last are a letter or digit |
| `arguments.mount` | 1 to 255 characters: `/`, or one or more parts that each start with `/` and go on with `A`–`Z`, `a`–`z`, `0`–`9`, `.`, `_`, `-`; no part is `.` or `..` |

## Decision

The first question answered with no decides:

| Step | Question | If not |
| ---: | --- | --- |
| 1 | Is the request well-formed? `arguments` only has to be an object here | `invalid` |
| 2 | Is the session open, and is now before its end? | `locked` |
| 3 | Does a current warrant of this client, in this environment, cover an operation that exists? | `denied` |
| 4 | Do the arguments follow the rules above? | `invalid` |
| 5 | Does one entry of one such warrant also cover the target and the value of every argument? | `denied` |
| | | `allowed` |

- The target is contacted only after `allowed`.
- `denied` never says why. An unknown target, an unknown operation and a
  forbidden one get the same answer.
- `invalid` says which field is wrong and what is expected. It never repeats
  what was sent.
- If several warrants cover the request, the one that ends last counts.
- An end is a time or the word `never`. At the exact time of an end the
  permission is already over. A missing end refuses.

## Result

```json
{ "mount": "/", "total_bytes": 64000000000, "available_bytes": 41500000000, "measured_at": "2026-12-28T09:00:00.000Z" }
```

| Field | Rule |
| --- | --- |
| `mount` | the one in the request |
| `total_bytes`, `available_bytes` | whole numbers from 0 to 9007199254740991; `available_bytes` is not above `total_bytes` |
| `measured_at` | a time that exists: UTC, ISO 8601 with exactly three decimals and `Z` |

No other field is allowed. A target that answers with anything else has failed.

## Fixture format

`given` is the situation of every case; a case may replace whole entries of it in
its own `given`. Times are ISO 8601 in UTC.

- `cases`: `request` is decided in that situation. `status` must be equal.
  `callsTarget` says whether the target may be contacted.
- `results`: `value` is a target's answer to a request for the mount `/`. `valid` says whether it is accepted.

JSON is compared as values: spaces and the order of fields don't matter. How a
request is run and its result read is in the [contract for jobs](jobs.md).
