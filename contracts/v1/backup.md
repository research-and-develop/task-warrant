---
type: contract
title: The file of a backup, v1
updated: 2027-01-01
scope: [backup, vault, encryption]
related: [service, cli]
---

# The file of a backup, v1

What [`twarrant backup`](service.md#backup) writes, so that it can be opened without TaskWarrant. The example is
[`backup.json`](../../tests/fixtures/v1/backup.json): a recovery key, a file and what is in it.

## Name

`taskwarrant-<vault>-<number>-<day>.backup`, such as `taskwarrant-3f9a1c20-000012-2027-01-02.backup`. The number has at least six digits and only grows. The newest copy of a vault is the
one with the highest number, whatever the days say. A file with any other name is never read as the newest, and never removed. Neither is one read as the newest whose first line says another vault, number or day than its name: it was renamed.

## Recovery key

256 random bits as 56 characters, in groups of four with `-` between them. The first 52 are the key in Base32 (RFC 4648, without filling), the last four are the first four of the Base32 of its
SHA-256, and only find mistakes. Spaces, `-`, line ends and small letters don't matter.

## Content

| Part | Bytes | |
| --- | --- | --- |
| first line | up to the first line feed, which belongs to it, at most 1,000 | JSON, readable for everybody |
| nonce | 12 | random |
| the rest | all but the last 16 | AES-256-GCM with the recovery key. The first line is its additional data |
| tag | 16 | |

The first line:

| Field | |
| --- | --- |
| `taskwarrant_backup` | `1`. A higher number is a later version, and nothing else may be assumed about it |
| `vault` | eight hexadecimal digits, random for each vault |
| `number` | of this copy, from 1 |
| `state` | 16 hexadecimal digits that stand for what is in it. Two copies with the same number and different ones come from a vault that was set back, or that exists twice |
| `made` | a time in UTC with three decimals |
| `computer` | small letters, digits and `-`, may be empty |
| `key` | the first 16 hexadecimal digits of the SHA-256 of `taskwarrant recovery key`, a line feed and the 32 bytes of the key. Tells another key from damage |

Behind it, as JSON in UTF-8: `version`, which is 2, `backup`, which is null, and `servers`, a list. Each has

- `name`;
- `login`: null, or `to` with `user`, `address`, `port`, `identity` and `is_old`, and `key` with `kind`, which is `ecdsa-p384`, and `private`, a PKCS #8 key in Base64;
- `secrets`: for each name a `value` and `ends`, which is a day, `never`, or null when nobody said it.

**A reader refuses** a file in which anything was changed, cut or added, one for another key, and a later version, and can tell these apart.
