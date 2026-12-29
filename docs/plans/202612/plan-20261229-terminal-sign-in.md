---
type: plan
title: Sign-in in the terminal
status: complete
created: 2026-12-29
updated: 2026-12-29
scope: [sign-in, service, cli, security]
related: [roadmap, design, threat-model, plan-20261229-audit-log]
---

# Plan: Sign-in in the terminal

**Goal:** the service starts locked. You open it with `twarrant unlock`, a password and a
code from your phone, for the agents you choose. A key that an agent made for itself
gives nothing.
**Roadmap:** phase 2, plan 3

## Starting point

`twarrantd` opens its session by itself, for every agent that has a key at that moment
(`src/demo/index.ts`), and after a lock only a restart opens it again. The operator's pipe
has two calls, `summary` and `lock`, and neither gives anything away
(`src/link/service-end.ts`). Every program of the account can read the operator's key, so
that key can't be the sign-in. What was agreed about it is in [design](../../design.md#sign-in).

Tried on 2026-12-29 with Node 26.15.1 on Windows and 24.16.0 in WSL:

| Question | Result |
| --- | --- |
| Argon2id in Node, without a package | yes, and it matches the test vector of RFC 9106 |
| 128 MiB, 3 passes, 4 lanes | 0.1 s on Windows, 0.16 s on Linux; 256 MiB takes twice as long |
| Does it hold up the rest, a lock above all? | hardly: at most 16 ms |
| **Absurd settings for it, such as 2 TiB** | an error on Windows. **On Linux the system killed the process** |
| Hidden input in a window of Git Bash (2.52), and in one started through `winpty` | works |
| **Git Bash with its console support switched off** | **Node sees no terminal.** With `winpty` in front it works |
| Letters such as `ä` and `€` | arrive whole |
| **Showing the prompt before the input is hidden** | **what is typed in between can be lost, or seen.** So hide first, then ask |
| A test that types into a real terminal, eight at once | works: `winpty`, found through `git --exec-path`, and `script` on Linux. `winpty` reports a wrong exit code without a window, so a small program in between writes down the right one |
| Replacing a small file safely | 2 ms, 11 at worst |
| **The same on Windows while another program has the file open** | **refused** |

## Decisions

Agreed earlier: password and second factor; the factor is on from the start, and turning
it off takes a valid one; recovery codes; nothing over Telegram; no open port.

Confirmed on 2026-12-29:

1. **The commands ask only in a terminal.** They take the password from no option, no
   variable and no pipe, so that nobody leaves it in a script by habit. This is no wall: a
   program can imitate a terminal, but it still needs the password and a code. Over
   SSH it takes `ssh -t`.
2. **The password has at least 15 characters** and no other rule. It alone will protect the
   file of the vault. Four or five random words do, or a password manager. A forgotten one
   can't be recovered: you set up anew, and once there is a vault, its secrets are gone.
3. **Wrong attempts.** A wrong password costs a second and never shuts you out, or any
   program could do that to you. Five wrong codes *with the right password* cause a pause
   for codes: one minute, then twice as long each time, up to a day. Recovery codes still
   work. After you sign in you see how many attempts failed, and whether one had the right
   password.
4. **You choose the agents.** `twarrant unlock claude codex` opens for these two. Without
   names it proposes those of last time, and Enter accepts. An agent that wasn't among
   them is listed as new and opens only when you type its name. `--all` opens for every agent
   that has a key at that moment. It lists them first, the new ones marked; a key made
   later gets nothing.
5. **Eight hours,** unless you say `--for 30m`, `--for 90d` or `--for never`. An unlock while
   a session is open replaces it and stops its jobs, and so does every change of the
   password or the second factor. You see how many jobs before you confirm.
6. **A QR code in the terminal** for the setup, with the secret as text below it, made by a small module of our own, about
   200 lines and no package. Otherwise you would type 32 characters into your phone. A
   mistake in it can't harm: the setup only counts once a code from the app was right.

## What you see

```
$ twarrant setup                          once
New password:
The same again:
[QR code, and the same as text]
Code from the app:
[eight recovery codes, shown only now]
Type one of them, to show that you have them:

$ twarrant unlock                         every day
Password:
Code, or a recovery code:
  claude, codex   host.disk_usage on web-01, slow-01, broken-01
  new: helper     not opened
Open the demo environment for claude, codex until 2026-12-29 18:05 (8 hours)?
Enter opens it, other names change it, Ctrl+C leaves it locked:
```

| Command | Does |
| --- | --- |
| `twarrant setup` | makes the password, the second factor and the recovery codes. Refuses when there are any |
| `twarrant unlock [agent… or --all] [--for <time>]` | as above. The first time there is nothing to propose, so it asks for names |
| `twarrant password` | changes the password |
| `twarrant second-factor new` | a new secret and new recovery codes, for a new phone; also turns it on again |
| `twarrant second-factor off` | turns it off. `twarrant status` then says so |

All need the service and, except for `setup`, a sign-in. Input, output and errors must all
be a terminal, or `twarrant setup > file` would leave the secrets in a file. If not,
they exit with 1 and say what to do: `ssh -t`, or `winpty twarrant.cmd unlock` in an old
Git Bash.

`twarrant mcp --environment demo`, the quick try in one process, still opens by itself.

## Shape

```
twarrant unlock ── pipe ── one connection ── src/sign-in ── <folder>/sign-in
  asks in the terminal        "signed in"      checks
```

| Folder | May import | Built-ins | Holds |
| --- | --- | --- | --- |
| `src/sign-in/` | `src/core`, `src/kit` | `node:crypto` | the check, codes, recovery codes, the pauses and the sealed file, as bytes. The page of plan 4 uses the same check |
| `src/kit/qr/` | nothing | none | text to a QR code, for any project |

`src/local` reads and writes the file, `src/cli/terminal.ts` is the only place that asks.

**Before it asks,** a command reads the summary: is there a sign-in, is it damaged, is the
second factor on? A service from before this plan doesn't say, and the command tells you to
restart it. It connects again only once you have typed everything.

**A sign-in belongs to one connection** and one thing: two minutes for an unlock, ten for
a change, because a new phone takes time. There is no token that could be stolen or
replayed. **There is at most one:** a newer one ends the one before. A lock ends it too,
and also a check that is still under way: that is looked at again after every wait.

**What Enter opens is what you saw.** After `sign_in` the command asks for an `offer`, for
these names and this time. The service answers with all of it: agents, targets and the
exact end, by its own clock. `open` carries nothing and opens the last offer. Other names
give a new offer. What was
typed before the question is thrown away, so a second Enter doesn't answer it.

**What an agent can be given** is said by the environment: in the demo three targets. The
service makes warrants from it for the agents you confirmed, also for one that got its key
after the start. Of the new ones at most 20 are shown, and how many more there are, or an
agent that makes thousands of keys would push the rest off the screen. One unlock is for at
most 100 agents, and all of them are shown.

**The longest time** is ten years, or `never`: beyond that a date can't be shown.

## The file

One file, `sign-in`, in the data folder:

- **Open to read:** its version, the settings and the salt of Argon2id, whether the second
  factor is on, wrong codes since the last right one and the end of the pause, and a
  checksum of it all.
- **Sealed** with AES-256-GCM, by the key that Argon2id makes from the password: the
  secret of the authenticator, the recovery codes not used yet, the last code used, and the
  agents of last time. The open part is bound to it, so a change there is noticed.

So there is no password hash beside it, a copy of the file doesn't give away the second
factor without the password, and the vault's key can be put in the same seal in phase 4.

- **Missing, damaged or good.** Damaged is what the checksum or the format says, also
  settings beyond their limits. Then `status` and `unlock` say so, and `setup` refuses,
  or damage would let anybody set up anew. Without the checksum, damage would look
  like a wrong password for ever.
- **A code counts as used once that is on the disk,** and only then is anybody signed in.
  If it can't be written, nothing opens. While another program holds the file, the
  service tries again for two seconds, without holding up anything else.
- **`setup` and a new second factor are written at the very end,** after a code from the new
  phone and one of the new recovery codes were typed. Until then the old ones hold, and
  the recovery code that let you in isn't used up either. So an interruption never leaves
  you with nothing, not even with your last code.
- **The service reads the file once, at its start.** An old copy doesn't revive a used
  code before the next one.
- **Starting over:** stop the service, delete `sign-in`, start, `twarrant setup`.

## The password and the codes

- **The password** is brought to one form of Unicode (NFC) first: `ä` can be one character
  or two, depending on the keyboard. Spaces in it count.
- **From the app:** 6 digits, 30 seconds, SHA-1, because every authenticator knows that.
  The code before and the one after count too, for clocks that differ. Each works once,
  and none that is older than the last one used.
- **By the computer's clock,** not by the service's own that never goes back: that one
  would stay wrong after a wrong clock was put right.
- **If the clock was far ahead once,** all codes would look old. A recovery code resets that.
- **Recovery codes:** eight, of 80 random bits. One stands in for the code, never for the
  password. Spaces, dashes and capitals don't matter. After using one you see how many
  are left; at the last one you are told to make new ones.
- **Wrong is wrong:** the answer doesn't say whether it was the password or the code, and
  comes after the same second. It reminds you that a code works once, and of the clock.
- **In a pause** every code from the app gets the same answer, until when, whatever the
  password was. A right code that was already used doesn't count as a wrong one.

## In the audit log

- New events: `sign_in_changed` with what changed, and `sign_in_failed`, counted per hour and
  reason: `wrong_password`, or `wrong_code` with the right password. `session_opened` also gets
  the agents and the factor: `code`, `recovery_code` or `none`. In older entries both are null.
- **What can't be recorded doesn't happen:** neither an unlock nor a change. The answer is
  `not_recorded`, and the service is locked then.
- **The log gets version 2.** An existing one is brought there in one transaction at the
  start of the service. `twarrant audit` reads both versions, because old logs were moved
  away and are only read.

## Security

- **The attacker controls** everything a program of the account can do: calls on the
  operator's pipe, the file, the keys, the start of the service.
- **Must never happen:** a session without a right sign-in; one for an agent or a time
  that wasn't shown before the confirmation; a password, code or secret in an argument, a
  log, an error or a file outside the seal; a sign-in that delays a lock or survives one; a
  client's connection that reaches one of these calls.
- **One check at a time,** each with a fixed amount of memory. Others wait in line, one per
  connection. A flood can keep you from unlocking, never from locking. The connection
  that is signed in is not the one pushed out when there are too many.
- **Text on the screen:** the password never appears. Secret and recovery codes are shown on
  the terminal's second screen, so that they aren't left in what you can scroll back to.
- **What stays open in the simple mode,** and goes into the threat model:
  - A program of your account can delete the file, set up a sign-in of its own, unlock,
    and put yours back. Only the log shows it, and it could change that too. In phase 4 it
    doesn't get the vault that way.
  - It can stop the service and wait in its place with the operator's key. The real
    `twarrant unlock` then hands it the password and a code. A false prompt does the same.
  - It can guess the password on a copy of the file, as fast as Argon2id lets it. With the
    password it also has the secret of the codes, and the pause doesn't matter to it.
  - It can read an agent's key and act as that agent while the session is open.
  - It can read in the log that a code was wrong, and so that the password was right.

  The password still protects what was stolen without running a program here, such as a
  backup. Everything else in this list ends only with the protected mode.

## Tasks

- [x] **1. A terminal for the commands, and one for the tests** (first: every test with a
  session needs it from now on)
  - Files: `src/cli/terminal.ts`, `tests/integration/lib/terminal.ts`, guards
  - Do: hide, then ask; backspace, Ctrl+C, pasting, keys that send control characters;
    drop what came early; the second screen; put the terminal back however it ends
  - Proof: typed into a real terminal, on Windows and Linux, and pushed early to see it on
    GitHub, which is **not tried yet**; no terminal or a redirected output gives exit code 1;
    the password is in no output
- [x] **2. The check**
  - Files: `src/sign-in/`, `src/local/sign-in-file.ts`
  - Do: codes, recovery codes, seal, settings with limits, pauses, one at a time
  - Proof: test vectors of RFC 6238 and 9106; every byte of the file changed in turn; a code
    twice, also by two at once; the clock a year ahead and back; full disk, file held open,
    killed while writing; the last recovery code and an interruption at every step; the
    pauses in simulated time, over a restart; equal answers for password and code
- [x] **3. The audit log, version 2**
  - Files: `src/core/journal/`, `src/audit/`, `contracts/v1/audit.md`
  - Proof: a log written by the version before is opened, continued and read; killed while it
    is brought to version 2, it is still whole
- [x] **4. The service starts locked**
  - Files: `src/daemon/`, `src/demo/`, `src/service/`, `src/link/`
  - Do: `sign_in`, the offer, `open`, `set_up` and the changes, for one connection; what can
    be opened; the summary
  - Proof: the time over, a lock before, during and after the check, a newer sign-in,
    another connection, a client's connection: nothing opens. Two setups at once: one
    counts. A lock during ten attempts is as fast as without. A log that can't be written
- [x] **5. The commands**
  - Files: `src/cli/commands/`, `contracts/v1/{cli,service}.md`, fixtures, `scripts/`
  - Do: the five commands; every test and script that counted on an open demo unlocks it
  - Proof: contract cases in a real terminal: set up, unlock for one of two agents, the other
    gets nothing; a new key gives nothing; lock and unlock without a restart; Enter twice
    after the code opens nothing by itself; a service of the version before
- [x] **6. The QR code,** black on white whatever the colours of the terminal are
  - Files: `src/kit/qr/`
  - Proof: the example of the standard; a plain reader in the tests
- [x] **By the owner:** scanned with a real phone, set up and unlocked on 2026-12-29; what the
  terminal kept had no secret in it
- [x] **By the owner, once more:** scan the smaller code that came out of that. Done, a phone read it
- [x] **7. Try to break it:** remove each check in turn; random bytes in the file and in the
  calls; `npm run clients`; a reviewer who didn't write it
- [x] **Docs:** contracts, design (also what [local vault](../../design.md#local-vault) says
  about an unlock in the simple mode), threat model (also the rows for the made-up key and
  the trick to unlock), `README.md`, `AGENTS.md`
- [x] **Roadmap review,** already done: pending plans and phases checked against what was learned

## Not in this plan

- The page on `localhost` and passkeys: plan 4
- A notice for failed attempts: plan 5. Here you see them when you sign in, and in the log
- Your own rules for what an agent may be given: they come with real targets, phase 4
- A sign-in for `twarrant audit`: with the protected mode
- Several operators: nobody needs it yet

## Changes while building

- **Names stay behind the sign-in, and the offer is a call of its own,** so that other names can
  be typed at the last question without signing in again.
- **Known and new** are two things: the file also keeps every agent that any unlock was for.
- **After a restart** the wrong codes with the right password are still reported.
- **A sign-in also ends by the clock,** because on Linux the other time stands still while a
  laptop sleeps, and what was unsealed for it is forgotten then.
- **Ctrl+C is heard while the service is at work,** and so is the end of the program, or the
  second screen would stay open with the secret on it.
- **After a wrong code the QR code is drawn again,** because the second screen can't be
  scrolled back.
- **The log written by the last commit of version 1** is a fixture, so that every later version
  can be tried on it.

- **After the owner's first try:** a `*` for each hidden character, gone again at Enter, so that
  the length of the password isn't kept or copied. The QR code takes 19 rows instead of 24,
  because the secret stands beside it, is written in the shorter way that QR codes have for
  capitals, and the issuer is named once. In a window that is still too small, Enter draws
  it again. `clients add` prints the whole command that connects an agent, and all output has its
  labels in one column.

## Review notes

- **Round 1, all angles, with tests on both systems:** the settings in the file need limits; a
  file held open on Windows blocks the unlock; the service's own clock is the wrong one for
  codes, and one jump ahead would have refused all of them for good; a shut-out after
  wrong passwords would be a gift to whoever wants to keep you out.
- **Round 2, my own:** two sign-ins at once could have written an old state over a newer one
  and revived a used recovery code, so there is only one; whoever fills the operator's
  connections could have pushed out the one that waits for the confirmation; names were
  readable before the sign-in; old logs that were moved away must stay readable.
- **Round 3, a reviewer that had not written the plan:** 19 findings, all taken up. The main
  ones: an interrupted change of the phone could have used up the last recovery code;
  damage looked like a wrong password; the end you confirmed could differ from the one
  that opened; a check could have outlived a lock; "only a person can unlock" was not
  true; the tests got a wrong exit code from `winpty`.
- **Round 4, over the changes:** the driver for the tests, tried again without a window, eight
  at once, on both systems. It also showed that the input has to be hidden before the
  question.
- **After building, another reviewer read the code:** nothing opened without a right sign-in or
  other than shown. Nine findings, all fixed. The main ones: in a rare overlap, a change
  brought back a recovery code that somebody else had just used; after a failed write the
  command said that nothing had changed, although everything was locked; Ctrl+C did nothing
  while the service was at work; a session could be opened while the service was ending.
- **Each protection removed in turn,** 133 changes: 44 went unnoticed at first, most of them in
  the part that belongs to one connection, which got tests of its own. Six are left: three
  are doubled by another one, and three only show in a power cut.
- **Random calls** over three connections, with locks, lost connections and failing writes, about
  57,000 steps: never a session without a right sign-in, or other than offered.
- **The QR code** is the same, square by square, as that of the library in npm, for 212 texts.
- **Claude Code and Codex** through a service that was unlocked in a terminal: 17 of 17 checks.
- **The smaller QR code** was read by jsQR, another library in npm: 1,494 of 1,494, with both
  borders, on black, grey and white.
- **The commands to copy** that `clients add` prints were pasted, with settings of their own for
  the test: Claude Code and Codex took them.
- **Not tried:** the smaller code with a real phone, `ssh -t`,
  `winpty twarrant.cmd` with an installed package, a laptop that really sleeps.
- **Verdict:** built. It is complete once the owner has scanned the smaller code. Before building: ready. The owner confirmed the six decisions on 2026-12-29 and added `--all`.
