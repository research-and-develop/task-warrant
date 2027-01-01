---
type: plan
title: Secrets over time
status: complete
created: 2027-01-01
updated: 2027-01-01
scope: [vault, secrets, servers, operator, notices, backup]
related: [roadmap, design, threat-model, plan-20261231-first-real-server]
---

# Plan: Secrets over time

**Goal:** a broken computer, a lost phone or a forgotten password costs you an evening and not your servers: every change is copied, encrypted,
to a folder of your choice, and one command brings it back. And a secret that ends is announced before it does.
**Roadmap:** phase 4, plan 4. Backup first, as the owner wants it

## Starting point

- **The vault is one file.** Its key stands in the seal of the sign-in ([`sealed.ts`](../../../src/vault/sealed.ts)), so without the password there is no way in, and a
  copy of the folder is worth nothing without it. Nobody has tried to bring one back.
- **Every change goes one way,** `#keep` in [`server-desk.ts`](../../../src/daemon/server-desk.ts), and always with a sign-in. So whatever a backup needs is at hand exactly when there is something new to copy.
- **A secret is only a text** ([`content.ts`](../../../src/vault/content.ts)). There is no place for a date yet. The vault has version 1, and a reader that knows only that takes anything else for damage.

**Measured on 2027-01-01** (Windows 11, Node 26.15.1), with a network folder that doesn't answer:

| Tried | Result |
| --- | --- |
| A sign-in while four calls to that folder hang in the same process | 21 s instead of 0.25 s: Node has four places for such calls, and the password needs one |
| `process.exit` while one call hangs | waits for it, 21 s in all |
| A bit changed anywhere in a file as planned below | refused, 252 of 252 |

So the service never touches the folder of the backup, and the command does it last.

## Decisions

Agreed with the owner on 2027-01-01:

1. **Any folder.** OneDrive, a network drive, a USB disk. TaskWarrant knows no cloud and sends nothing anywhere itself.
2. **A recovery key of its own opens a backup,** not the password. 256 random bits, shown once, kept by the owner in a password manager or on paper. It also helps whoever
   forgot the password or lost the phone with all recovery codes. Without it a backup is worthless.
3. **Ten copies.** If the folder can't be reached, the change counts all the same, with a warning, and the copy is made up for later.
4. **After its end a secret still works.** The date is a note, so it only causes warnings: from 14 days before at every unlock.
5. **The ten are the five newest and the last one of each of five earlier days.** Whoever adds six servers with their secrets makes more than ten changes in an evening. With simply the last ten, every older state would be gone by then.
6. **A restore locks first,** and replaces everything at once. Nothing of an open session can then work with half old and half new servers.

Left out with the owner's consent: trusted scripts, the log, the sign-in and the keys of agents. A new computer has its own.

Settled while planning, each with the reason:

- **The service encrypts, the command copies.** After each change the service puts the encrypted copy into `outbox` in its own folder, under the checksum of the vault that it belongs to. The command carries it to the
  folder of the owner. Encrypted with a random key it is no secret, so this needs no sign-in, and the protected mode of phase 5 can keep the same way.
- **The recovery key and the folder stand in the vault.** Nobody changes them without the password, no new format of the sign-in is needed, and a backup leaves both out of its own content.
- **Version 2 of the vault only when it is needed:** once there is a date or a backup. A reader says `written by a later version` from now on, instead of calling it damaged.
- **Each copy has a number that only grows,** and the newest is the one with the highest. A clock can be wrong.

## How it looks

```
$ twarrant backup on "C:\Users\me\OneDrive\TaskWarrant"
   (signs in, then shows the recovery key on a screen that goes away again)
Paste the recovery key from where you keep it now: ********
Backup is on. The first copy is written, and your key opens it.

$ twarrant secrets set DB_PASSWORD web-01
DB_PASSWORD for web-01:
Until when does it work? A date such as 2027-12-31, 90d, or never: 2027-06-30
DB_PASSWORD is set for web-01. It ends on 2027-06-30.
Backup written.

$ twarrant restore "C:\Users\me\OneDrive\TaskWarrant"
Recovery key:
Backup        number 12, made on 2027-01-02 18:44 on my-pc. It is the newest in this folder
Brings back   web-01, web-02, db-01
Changes       cache-01: another address, another DB_PASSWORD
LOSES         web-03, which is here and not in the backup
Type yes to lock and replace everything, Ctrl+C leaves it:
```

| Command | Does |
| --- | --- |
| `twarrant backup` | while unlocked: where it goes, when the last copy was written, and whether one is missing. Makes up for it |
| `twarrant backup on <folder>` | switches it on, with a new recovery key. Again, for another folder or another key |
| `twarrant backup off` | ends it. The copies stay where they are |
| `twarrant backup check [file]` | asks for the recovery key and says what is in the newest copy, or in that one. Changes nothing |
| `twarrant restore <file or folder>` | shows the differences, asks, and replaces everything |
| `twarrant secrets set … [--ends <date>]` | asks for the end if it isn't given. `never` has to be said |
| `twarrant secrets ends <NAME> <date> <server>...` | another end for the same value |

- **After a forgotten password:** stop `twarrantd`, rename its folder, `setup`, `restore`. That way is written down, tested, and said by `unlock` after the last wrong attempt.
- **`unlock` says what matters now:** secrets that end within 14 days or have ended, those without a date, a copy that is missing, and that there is no backup at all.
- **The file:** one readable line with the version, the id of the vault, the number, the time, the name of the computer and a fingerprint of the key. Behind it everything else, AES-256-GCM, bound to that line. So another key, damage
  and a later version can be told apart. The format gets a contract, so that it can be opened without TaskWarrant.

## Security

| Attack or accident | What holds |
| --- | --- |
| Somebody gets the copies, from the cloud or the disk | 256 random bits can't be guessed, also not by a quantum computer. Readable are only the line above, never the names of servers |
| A false or changed copy is put there | It doesn't open with the owner's key |
| An old copy is put there as the newest | The number and the time are inside the seal. `restore` shows them with every difference, and what would be lost takes a typed `yes` |
| All copies are deleted or overwritten | **Not stopped:** whoever works under this account can do it. A cloud keeps older versions. The next `unlock` or `backup` misses the copy and writes it again |
| An agent switches it off, or sends it elsewhere | Takes the sign-in, like every change of the vault, is in the log and causes a notice. `unlock` names the folder |
| An agent reads the recovery key | It is shown once, on the second screen, to whoever signed in. No command shows it again. It never stands in the log, an error or a file of ours that isn't encrypted |
| The folder hangs | Only the command waits. What was changed is safe before, and the command says so after three seconds |
| We delete a file of somebody else | Only files with our exact form of name, this id and a lower number are removed, and only after the new one was read back |
| A secret that was taken away lives on in older copies | **On purpose,** and said. It counts as known to whoever has copy and key: change it at its server |
| A restore brings back old secrets | Each that differs is named before |
| The computer stops in the middle | File, then seal, then outbox, then the folder: each step finds out at the next command what the one before left |

## Tasks

- [x] **1. Version 2 of the vault, and the file of a backup**
  - Files: `src/vault/{content,sealed,backup}.ts`, `contracts/v1/backup.md`, `tests/fixtures/v1/backup.json`
  - Do: `secrets` with a value and an end (`never`, a date, or not said), `backup` with key, folder, id and number; the recovery key as text, with a check that finds a typing mistake
  - Proof: a vault of version 1 opens and stays version 1 until it needs 2; each bit changed is refused; another key, damage and a later version are told apart; the file opens with the fixture's key and nothing but `node:crypto`
- [x] **2. The outbox, and carrying it on**
  - Files: `src/daemon/server-desk.ts`, `src/daemon/backup-desk.ts`, `src/local/{outbox,backup-folder}.ts`
  - Do: one copy after each change; write, read back, and then remove what is more than ten (decision 5)
  - Proof: a crash at each step, a folder that is gone, full, read-only or hangs; a clock that was set back; files of others, of another vault and the double names of a cloud stay; a lock and a sign-in take no longer while the folder hangs
- [x] **3. `twarrant backup`**
  - Files: `src/cli/commands/backup.ts`, `src/core/operator/desk.ts`, `src/link/desk-words.ts`, log and notices
  - Proof: with the real terminal; the key never shows up in the log, a file or the scrollback; nothing is switched on until the key was pasted back
- [x] **4. `twarrant restore`**
  - Files: `src/cli/commands/restore.ts`, `src/vault/differences.ts`, `src/daemon/backup-desk.ts`
  - Proof: on an empty folder with a new password, on a damaged vault, and over one that is in use, where jobs end first; the restored vault logs in to a server in a container; from Windows to Linux and back; 200 servers
- [x] **5. End dates**
  - Files: `src/core/servers/ends.ts`, `src/cli/commands/secrets.ts`, `servers`, `src/vault/changes.ts`
  - Proof: dates that don't exist, in the past, `90d` over the end of a month; all servers or none; a secret of before says `no end given`
- [x] **6. Warnings before the end**
  - Files: `src/daemon/offer.ts`, `src/cli/commands/unlock.ts`, `src/service/` for the day that begins, log, notices
  - Do: at every unlock from 14 days before, in short form for many servers. In a session that stays open also in the log and as a notice, at 14 days, 3 days and on the day
  - Proof: a session of months, a computer that slept over the day, a clock that jumps; each is told once
- [x] **7. An independent review** that tries things: to lose the vault, to restore something false, to get at the key, to make us delete something else
- [x] **8. A trial from end to end:** `backup on`, `backup check`, and a restore into a second folder. Not with OneDrive, which the owner doesn't have now, see below
- [x] **Docs:** contracts, design, threat model, README, with the way back after a forgotten password
- [x] **Roadmap review.** With it the MVP is built. The audit that ends phase 4 comes next, as after phases 2 and 3

## Not in this plan

- New keys for all servers after a theft. Until then: `servers remove` and `add`, one after the other
- Adding many servers at once, which has no plan yet
- Sharing a vault between computers. A restore on a second one makes a copy that goes its own way
- A secret that ends by itself or is renewed by us
- Reminders while it is locked: nobody can read the dates then, and nothing uses the secrets

## Changes while building

- **The recovery key stands on one line,** not on two: whoever copies it gets all of it. It has 56 characters, so it fits into every window.
- **Files outside of our folder** are read and written only by `src/local/other-folder.ts`, and only commands use it.
- **After a third wrong password** the command names the way back. The whole folder is renamed, and no single file deleted, so a step that went wrong can be undone.
- **The independent review** found no way to the key, to a secret, past a sign-in or to a lost vault. What it found is fixed, each with a test: a renamed old copy counted as the newest; an unlock named
  20 servers with an ending secret and not how many more; a folder of the service that was set back wrote over newer copies, so each copy now has a mark of its state; a damaged copy counted as there; a link in the
  operator's folder was written through; a slow copy could bring a removed server back into the open vault; a clock that was wrong once silenced the warnings; one failed read of the vault switched the backup off; a later content read as damaged; a lock left an opened backup in memory.
- **Left as it is:** a TaskWarrant from before this plan calls a vault of version 2 damaged. Nobody else has one.
- **Proved on the way:** Ctrl+C ends a command at once whose folder hangs (a dead network folder, in a real terminal). A server whose vault came from a backup lets us in with the same key. A copy
  that was made on Windows comes back on Linux, where the contract's test opens it.
- **The trial of task 8** ran by machine with made-up servers, with the owner's agreement, in three places: a folder on the disk, the folder of a file server, and a real network path to a Samba server that was switched off in between.
  In each, eight changes left the five newest copies, a change while the folder was away was made up for by `twarrant backup`, files as a sync program leaves them (`… (1).backup`, `…-MY-PC.backup`, `desktop.ini`) misled nothing, and a second TaskWarrant got
  every server and secret back. Found and fixed: a network folder out of reach was only called `UNKNOWN`. Windows itself needs some seconds until it finds a server that is back. **Not proved:** OneDrive itself, above all a copy that it keeps only in the cloud.

## Review notes

- **Round 1, failure and races:** the first draft let the service write into the folder. The measurement ended that. It also counted copies by their time, which a clock that was set back would turn around: now by number.
- **Round 2, authority and leaks:** the folder stood in a readable file, where any program could have changed it unseen. It is in the vault now. A plain `backup` while locked therefore only says that it is locked, as `servers` does.
- **Round 3, hostile input and data loss:** removing old copies is the only place where we delete outside of our folder, so it got its own rule. "The last ten" would have lost every older state in one evening: decision 5.
- **Round 4, unproven claims and scope:** open are whether Ctrl+C ends a command whose folder hangs (task 2), and how OneDrive treats a file that is replaced (task 8; still open, but no copy is replaced unless it was damaged). A warning in the log while locked was dropped.
- **Verdict:** ready. The owner confirmed decisions 5 and 6 on 2027-01-01.
