---
type: plan
title: The first real server
status: complete
created: 2026-12-31
updated: 2026-12-31
scope: [servers, vault, secrets, ssh, security]
related: [roadmap, design, threat-model, plan-20261231-agents-run-scripts]
---

# Plan: The first real server

**Goal:** you add a server with one command, and after an unlock your agents run trusted scripts on it. TaskWarrant keeps the
login and the passwords encrypted. No agent sees them, and not even a script sees the key of the login.
**Roadmap:** phase 4, plan 1

## Starting point

- Agents run trusted scripts, but the targets are [two fixed names](../../../src/demo/index.ts) and the secrets are
  [made up](../../../src/demo/made-up-secrets.ts). Nothing reaches a server.
- The runner already takes its secrets from [one replaceable place](../../../src/runner/run-script.ts) (`SecretSource`).
- The [file of the sign-in](../../../src/sign-in/sealed-file.ts) has a sealed part that only the password opens. The key of a vault fits in there.
- A script finds [none of your logins](../../../contracts/v1/scripts.md#running). In the try with real clients each agent made up its own way to log in.

Tried on 2026-12-31 with a throwaway server on this computer (OpenSSH 9.6), from Windows with the `ssh` of Git (10.2) and from Linux (9.6):

| Tried | Result on both |
| --- | --- |
| The service signs the login, and the script never has the key | works, 0.2 s for a login, also with 8 at once |
| A server with another identity than the one on record | refused, before anything is sent |
| A server that only knows the old key exchange | refused: `no matching key exchange method` |
| Stop a script while a silent command runs on the server | **that command goes on to its end** |
| The same while it prints, or with `timeout` in front of it | it ends |

On Windows also: a plain `ssh web-01` takes our settings in Bash and Node. The file that leads to the key needs the attribute "system" there, or
`ssh` doesn't accept it. And `ssh-keygen -Y sign` uses our key without any server, so that part can be tested everywhere.

## Decisions

Confirmed by the owner on 2026-12-31, the first one with an exception for old servers. The first two were the [open decisions](../../design.md#open-decisions) that blocked this phase.

1. **The key exchange has to be hybrid,** classical and post-quantum together. So what is recorded today can't be read by a quantum computer
   later. Servers can do it from OpenSSH [8.9](https://www.openssh.com/txt/release-8.9) (2022) on. **An older one can be added too,** so that agents can help to upgrade it:
   `servers add` warns and asks, `twarrant servers` marks it as `OLD ENCRYPTION`, and the first `servers check` after the upgrade ends the exception by itself. OpenSSH announced on 2026-12-28 that it will
   [switch off the old ways step by step](https://www.openwall.com/lists/oss-security/2026/12/28/5).
2. **Signatures don't have to be post-quantum yet.** One can only be forged at the moment of a login, not years later. OpenSSH has had such
   signatures switched on since [10.6](https://www.openssh.com/txt/release-10.6) (October 2026), but few servers have that. So our keys are ECDSA P-384, which OpenSSH now makes by
   default because it trusts the smaller curves less. The vault names the kind of each key, so a better one can follow. Passkeys stay as they are.
3. **TaskWarrant makes a key of its own for each server,** and you put one line on that server. Your own SSH keys are never used, and you can
   take ours away without touching yours.
4. **A script says `# login: ssh` when it needs the server,** and then simply calls `ssh "$TWARRANT_TARGET" …`. When you trust it, that
   line stands above the question. The key stays in the service, and one for `web-01` opens only `web-01`.
5. **An unlock opens all your servers, and a new one counts at once,** as with scripts. Adding one takes the same sign-in.
6. **A secret belongs to a server and has at least 8 characters.** Shorter ones can't be hidden reliably in the output. The same one can be set for several servers at once.
7. **If you forget the password, the secrets are gone.** Nobody can open the vault without it. `setup` says so, and the originals should stay in your password manager. A backup comes in plan 4.
8. **`web-01` and `db-01` of the demo go,** and the service starts with `twarrantd` alone. For scripts that work on your PC or with a service on the internet you add a
   name without an address: `twarrant servers add this-pc`.
9. **A stop here can't end everything on the server.** The guide teaches agents to put `timeout` in front of remote commands. When a script with a login was
   stopped, the agent is told that something may still run.
10. **The trial of the protected mode moves to phase 5.** The [design](../../design.md#local-vault) wanted it before the first real secret. Its result changes nothing here: vault and
    login are the same in both modes. Until then a program under your account that sets out to get the secrets can, while the service is unlocked.

Confirmed by the owner on 2026-12-31, after their questions:

11. **Sudo without a password, for a user that only TaskWarrant uses.** `servers add web-01 taskwarrant@203.0.113.5 --new-user` shows a block to paste on the server once. It makes that
    user, without a password, with our key and with sudo. A password for sudo would protect little: it would lie in the same vault as the key, and each script would see it.
12. **Where sudo has to ask for a password,** it is a secret like any other, `SUDO_PASSWORD`, and the script that names it gets it. The guide shows how to hand it over without a command line.
13. **For servers where agents should only look,** add a user without sudo. The same server can have both: `web-01` and `web-01-admin`.
14. **Securing a server becomes part of plan 2:** a script that reports what is not as it should be, and one that puts it right.

*Defaults,* cheap to change: 200 servers, 20 secrets for each, 4 KiB for each secret.

## How it will feel

```text
$ twarrant servers add web-01 deploy@203.0.113.5

Identity   SHA256:4kq…  (ED25519)
           The same as your own ssh has on record.
Enter goes on, Ctrl+C ends it.

Password: ****************
Code: ******

Put this line on the server, as deploy, at the end of ~/.ssh/authorized_keys:

   ecdsa-sha2-nistp384 AAAA… taskwarrant

Enter tries the login.

web-01 is ready. Nothing is unlocked now. For your agents: twarrant unlock
Your scripts also want DB_PASSWORD there:

   twarrant secrets set DB_PASSWORD web-01
```

If your own `ssh` doesn't know the server yet, it says so, and shows the command that prints the identity on the server, to compare.

| Command | Does |
| --- | --- |
| `twarrant servers` | lists them, with the names of their secrets, while the service is unlocked |
| `servers add <name> [<user>@<address>[:<port>]]` | adds one, as above |
| `servers change <name> [<user>@<address>[:<port>]]` | another address or user, or a new identity after a reinstallation: shows the old and the new. Key and secrets stay |
| `servers check <name>` | tries the login |
| `servers remove <name>` | forgets it with its secrets, stops what runs there, and shows the line to take off the server |
| `secrets set <NAME> <server>...` | asks for the value, hidden, once for all these servers |
| `secrets remove <NAME> <server>...` | forgets it |

All but the first ask for the sign-in. None of them locks, and no value is ever shown again.

## How it works

- **The vault is one encrypted file** (AES-256-GCM) in `~/.taskwarrant`, with addresses, identities, secrets and one private key for each server. A key is never written anywhere else, and the server only has its public half. Its random key and its checksum are in the sealed part of the sign-in. So
  it takes the password, an old copy that is put back counts for nothing, and a new password doesn't need a new vault.
- **It is open in memory from the unlock to the lock,** or to the end of the session. While locked, nothing in the service can read it.
- **A change writes the new file, then the seal, then deletes the old one.** Wherever it stops, the state before or the one after counts.
- **For each run the service opens a small key service,** in the way of `ssh-agent`: it can name the public key and sign, nothing else. On Linux it is a socket in the folder
  of the run, on Windows a port on this computer that takes a random word from that folder. It ends with the run.
- **`ssh` gets settings that allow one server:** its address, user and identity, only hybrid key exchange, no question, no key from elsewhere, no forwarding of the key.
- **Trying the login** goes the same way as a script, with a fixed one that only says `true`. So if it works, scripts can log in too.

## Security

What an attacker controls: every call of an agent, what a server sends, the network on the way, the files in the repository, and any program under your account.

| Attack | Answer |
| --- | --- |
| A script or an agent wants the key of the login | it never gets it. While the script runs it can log in, afterwards not |
| Somebody between here and the server | the identity you confirmed must fit, or nothing is sent. What is recorded can't be read later |
| A false identity while you add the server | shown for comparison, and compared with what your own `ssh` knows. If you confirm a wrong one unseen: **not stopped** |
| A script for `web-01` goes to `db-01` | it has only the key, the address and the secrets of `web-01` |
| Address, user or name with signs for a shell, an option or a new line | only letters, digits and a few signs that mean nothing there, checked by the service. They go into a file, never onto a command line |
| Copy the vault, or put back an old one | useless without the password; an old one doesn't fit the seal |
| The vault is damaged | nothing opens, and `unlock` says why. It is never replaced by an empty one |
| A secret in the log, a notice, an error or the terminal | names only. Nothing gives a value back, and a test looks for it in all of them |
| An agent runs `twarrant servers` in its own shell | it sees names, addresses and names of secrets while unlocked. It could find the same in your own `~/.ssh` |
| Read later what was recorded on the way to an old server | **not stopped** while it is marked `OLD ENCRYPTION`. The key is never sent, but secrets that a script sends are. Change those after the upgrade |
| Whoever gets the key of a user with sudo | **has the whole server.** So the key never leaves the service, and `servers remove` shows the line to take off |
| A script does more on the server than it says | **not stopped:** it may do what that user may. Use one with few rights; the same server can be added twice, as `web-01` and `web-01-admin` |
| A server gives an agent orders in its output | **not stopped,** as before: the tools call it data |
| A program under your account reads our memory, or the environment of a script | **not stopped** in the simple mode. Phase 5 |
| A flaw in `ssh` itself | keep it up to date: 10.7 of 2026-12-28 fixes many, and Git for Windows brings its own |

## Tasks

- [x] **1. The login without the key,** first, because everything else rests on it
  - Files: new `src/ssh/` (key, key service, settings), `src/runner/`, `src/core/scripts/header.ts`, `contracts/v1/scripts.md`
  - Do: the key `login` in the first lines; the attribute on Windows through the helper that is there already; `scp` and `sftp` too
  - Proof: against a throwaway server the five trials above, from Bash, Python and Node; 32 at once; the key is in no file, no environment and no output.
    Where a computer has no such server, `ssh-keygen -Y sign` proves the key service. A test that was left out says so, and on GitHub's Linux it may not be
- [x] **2. The vault**
  - Files: new `src/vault/`, `src/sign-in/sealed-file.ts`, `src/local/`
  - Proof: interrupted at each step; an old, a damaged, a foreign and a later one; a sign-in file without servers can still be read by the TaskWarrant of today
- [x] **3. The service opens and closes it**
  - Files: `src/daemon/`, `src/service/`, `src/demo/`, `src/core/policy/`
  - Do: targets from the vault instead of the two names; `twarrantd` without an option; the demo of `twarrant mcp` stays as it is, and can't reach the vault (guard)
  - Proof: nothing readable after a lock, the end of a session and a restart; a server that is added, changed or removed while a job runs
- [x] **4. `twarrant servers`**
  - Files: `src/cli/commands/servers.ts`, `src/daemon/`, `src/link/`, `contracts/v1/service.md`
  - Do: also the block for a user of its own. It changes nothing when it is pasted twice, and checks the file for sudo before it counts
  - Proof: in a real terminal: known, unknown and changed identity, no answer, server too old, and the same one after its upgrade, line not there yet, Ctrl+C at each question
- [x] **5. `twarrant secrets`,** and what is still missing
  - Files: `src/cli/commands/secrets.ts`, `trust.ts`, `unlock.ts`, `src/mcp/tools.ts`
  - Do: `trust`, `unlock` and the answer for the agent name the missing secret, with the command for you
  - Proof: too short, too long, pasted with several lines, several servers at once
- [x] **6. The guide:** how a script logs in, `timeout`, how to hand a password to the server without a command line, sudo with and without one, what exit code 255 means
  - Files: `src/cli/guide.ts`
  - Proof: its examples run against the throwaway server. `sudo` in a container that is thrown away, also what `timeout` does to a command of root
- [x] **7. Log and notices:** servers and secrets that came, changed or went, by name
  - Files: `src/audit/`, `src/core/journal/`, `src/notices/`, `contracts/v1/audit.md`, `contracts/v1/notices.md`
  - Proof: logs of all earlier versions are still read
- [x] **8. Real clients** with the throwaway server and your quota: Claude Code and Codex each write a script that logs in, told no more than "use TaskWarrant"
- [x] **9. Your first server.** Handed over: you add it yourself, on your PC. I see neither the address nor a secret, and connect to nothing. We start with a script that only reads
- [x] **Docs:** design with decisions 1 and 2, threat model with the table above, README, `AGENTS.md`
- [x] **Roadmap review**

## Not in this plan

- **Plan 2, study and secure a server:** the script that studies one and its overview; a check of its security, and a script that puts it right: no logins with a password, none as root, updates by
  themselves, a firewall. It must not lock you out: it first proves that the key works in a second connection, and takes its change back by itself if the login fails afterwards
- **Plan 3, many servers:** one call for several, choosing servers at the unlock
- **Plan 4, secrets over time:** an end date with a notice before it, backup and restoring
- **Phase 5:** the protected mode, with its trial on Windows
- Upgrading a whole system, such as Ubuntu 20.04 to 22.04: it takes longer than the hour of a script, restarts the server, and should have a snapshot and you beside it
- Servers behind another server (a jump host), existing keys, secrets of several lines, secrets from another password store: when one of them is missed
- Encryption of connections that a script makes by itself, such as to a database over the internet: we can't check it. The guide leads over `ssh`

## Changes while building

All on 2026-12-31:

- **The demo no longer connects service and broker.** That is `src/environment` now, for the real servers and the demo alike, so the demo has no way to the vault (guard: `layering`).
- **A script is listed also when no server has all it needs,** with empty `targets`, and the tools say what the user has to do. Otherwise an agent would not know why its script is missing.
- **`servers add` looks before the sign-in,** so nobody has to hurry while they compare the identity. `change` needs the sign-in first, because only the vault knows the old one.
- **The login can be tried for ten minutes after the change,** without another sign-in: the line has to get onto the server first.
- **If your own `ssh` has another identity on record, Enter isn't enough:** `yes` has to be typed.
- **`timeout` works in front of `sudo` too,** at least on Debian 13. The guide puts it behind anyway.
- **`/tmp` on Windows went away when two scripts overlapped.** GitHub's check found it; here an open Git Bash hid it. It is older than this plan.
- **200 servers with 20 secrets each** were too many for one answer of `twarrant servers`, so it comes in parts. Found by trying it.

What was tried by hand on 2026-12-31: the block for a new user, twice, in a container with Debian 13, with logins, `sudo` with and without a password, and `timeout` on both sides of it. Claude Code 2.1.358 and
Codex 0.180.0 each wrote a script that logs in, with `timeout` at the right place and no secret on a command line, told only "use TaskWarrant". **Not tried:** a server
on the internet, one older than OpenSSH 8.9 other than our own imitation, and distributions besides Debian.

## Review notes

- **Round 1, all angles:** the key as a file or variable would have been in reach of every script, hence the key service. The `ssh-agent` of the system can't be used: on Linux it hides from
  the guard that ends everything. A stop doesn't reach the server (tried), hence decision 9. An old vault put back would have brought back removed servers, hence the checksum in the seal.
- **Round 2, over the changes:** `servers add` for a reinstalled server would have lost its secrets, hence `change`. Without a name that has no address, scripts for this PC would have had
  no target any more. User names such as `app` are too short for a secret: the guide shows one secret for the whole login, such as `DB_URL`.
- **Round 3:** nothing new.
- **Round 4, after the questions of the owner:** without an exception nobody could have used this to upgrade an old server. Sudo was missing altogether. A `timeout` in front of `sudo` may not be able to end
  a command of root, so it probably has to stand behind it.
- **Verdict:** ready; the owner confirmed all fourteen decisions on 2026-12-31
