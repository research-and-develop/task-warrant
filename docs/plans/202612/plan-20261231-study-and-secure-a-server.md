---
type: plan
title: Study and secure a server
status: complete
created: 2026-12-31
updated: 2027-01-01
scope: [scripts, servers, security, guide]
related: [roadmap, design, threat-model, plan-20261231-first-real-server]
---

# Plan: Study and secure a server

**Goal:** you add a server, and an agent can tell you what runs there, what is unsafe, and put the two most important things right:
no logins with a password, and security updates by themselves. It can't lock you out while doing so.
**Roadmap:** phase 4, plan 2

## Starting point

- Scripts log in with [`# login: ssh`](../../../contracts/v1/scripts.md#logging-in), but none exists yet. Each agent would write its own.
- The [guide](../../../src/cli/guide.ts) teaches how to write a script. Nothing teaches how to get to know a server.
- An agent gets at most [24 KiB of output](../../../contracts/v1/scripts.md#how-it-ends), the beginning and the end. A study has to fit in there.
- Each `ssh` of a script is a [login of its own](../../../src/ssh/settings.ts) (`ControlMaster no`), so a second one really proves that logging in still works.

Tried on 2026-12-31 in two throwaway containers, Debian 13 (OpenSSH 10.0) and Ubuntu 24.04 (9.6), with the same result on both. The change waits on the
server for a word from here, `keep`, and takes itself back without it:

| Tried | Result |
| --- | --- |
| A second login works, then `keep` | the new settings stay, and the server offers only `publickey` |
| The new settings shut us out | the second login is refused, and the old ones are back |
| `ssh` is killed here, as at a stop or a lock | back within 0.1 s |
| `ssh` is frozen, as when the network is gone | back when the waiting time is over |
| The process of this login is killed on the server | back |
| Settings that aren't valid | never loaded |
| Our file as `99-…`, beside `50-cloud-init.conf` with `PasswordAuthentication yes` | **no effect:** the first value counts. As `00-…` it works |
| A login at once after the reload | **refused for a moment,** so it has to be tried again |
| A `Match` block for one user | wins over our file, and only `sshd -T -C user=…` shows it |

The same way was tried on 2027-01-01 on Alpine 3.22, Fedora 43, Rocky 9.9 and Alma 10.3, with a login that works, one that is shut out, and `ssh` killed. It held on all four. What is different there:

| System | Found |
| --- | --- |
| Alpine | no Bash, `sudo`, `useradd`, `visudo` or `ss`. `adduser`, `timeout` and `base64` are there. **The block of `servers add --new-user` fails.** With `sudo` from its packages and three other lines it works, also when pasted twice |
| Rocky 9 | OpenSSH 9.9, but the hybrid key exchange is switched off by the system's own policy. `update-crypto-policies --set DEFAULT:PQ` switches it on. **`servers add` says wrongly that this server is older than OpenSSH 8.9** |
| Fedora, Rocky, Alma | the block works. Kerberos logins stay beside keys. Updates by themselves come from `dnf-automatic`, on Fedora from `dnf5-plugin-automatic`, and both systems mark which ones are for security |

**Not tried:** the reload through systemd and OpenRC and the rules of SELinux (containers have none of them), and a real server.

## Decisions

Confirmed by the owner on 2026-12-31, the last one changed at their wish on 2027-01-01:

1. **The scripts lie in this repository, in `library/`.** They fit any server, everybody can read them, and they are tested here. You trust them like any other:
   `twarrant trust library`. Your own scripts and all notes about your servers go into your private repository. **They have no special rights:** nothing in TaskWarrant
   knows them, none is trusted by itself, and a new version of TaskWarrant doesn't change the one you trusted: it shows as `CHANGED` until you trust it. A script belongs there only if almost every server needs it.
2. **Four small scripts instead of one large one,** so that you can trust each for itself, and two of them only read:

   | Script | Changes |
   | --- | --- |
   | `study-server` | nothing. What the server is, and what runs there |
   | `check-server` | nothing. About 15 points, each `OK`, `PROBLEM` or `NOT SEEN`, with what to do |
   | `secure-logins` | who can log in: only with a key, no longer with a password |
   | `automatic-updates` | installs security updates by itself from then on |

3. **`secure-logins` refuses while nobody but TaskWarrant has a key.** You would be out, even though TaskWarrant is not. It then says how to put your own key
   there. And it can be undone: `do: undo` brings the old settings back, for as long as TaskWarrant gets in.
4. **`root` is your choice at each run:** `with-key` or `never`. `never` is refused when only `root` has a key of yours, or when TaskWarrant itself logs in as `root`.
5. **The firewall is only checked, not changed.** This differs from what the [last plan](plan-20261231-first-real-server.md#not-in-this-plan) announced. Docker opens its ports past `ufw`, a swarm needs ports between its servers, and a rule that is
   wrong stops your services, which a second login doesn't notice. `check-server` lists which ports are open to everybody and what is behind them. A script for one certain server can follow.
6. **Only security updates, and the server never restarts by itself.** `check-server` says when a restart is due. An update may restart a service for a moment, a database too.
7. **The agent writes an overview,** `servers/web-01.md` in your private repository, from the output of `study-server`. How, says a new page: `twarrant help servers`. TaskWarrant doesn't store it.
8. **All four work on Ubuntu, Debian, Alpine, Fedora, Rocky and Alma.** On other systems `study-server` and `check-server` say what they can see, and the other two change nothing and say why.
   Alpine doesn't mark which updates are for security, so there `automatic-updates` takes all of the version that is installed, and never moves to the next one.
9. **On Alpine the block for a new user installs `sudo`,** so that a script is written in one way for every system.

*Defaults,* cheap to change: 60 seconds of waiting before a change takes itself back; at most 20 KiB of output.

## How it will feel

```text
you    >  Get to know web-01, and tell me whether it is safe.

agent     runs study-server and check-server, writes servers/web-01.md

          web-01: Ubuntu 24.04, 4 CPUs, 8 GB. Docker with 6 containers, nginx in front, PostgreSQL 17.

          PROBLEM   Passwords are allowed for logins. 2,311 wrong ones in the last 7 days
          PROBLEM   PostgreSQL (5432) is open to everybody, through Docker
          PROBLEM   14 security updates are waiting, and none come by themselves
          OK        Root can't log in with a password

          I can switch off the passwords and switch on the updates. You have a key of your own there
          (you@laptop), so you stay in. Shall I?
```

## How it works

- **Each script has two parts:** a small one that runs here, and a file with the commands for the server, named in a `file` line. That one is for plain `sh` and the small tools of Alpine. You see both when you trust it.
- **`study-server` names things, and never their settings:** system, disks, memory, open ports with their program, services that were added, timers, containers with image and state, stacks, names of web sites,
  versions of databases. **No environment, no command line, no label, no line of a cron job and no content of a configuration file,** because passwords stand there. If it can't see something without `sudo`, it says so.
- **`check-server` asks the programs what counts, not the files:** `sshd -T` for each user that can log in, `ss` or `netstat` for the ports, `apt`, `apk` or `dnf` for the updates. What it couldn't find out is `NOT SEEN`, never `OK`.
- **`secure-logins`, step by step:**
  1. Look: does it know the system, does somebody else have a key, is there a way to log in that it doesn't understand, such as `AuthenticationMethods` or a `Match` on an address? Then it changes nothing and says why.
  2. Take a lock on the server, so that two of them never run at once, also when the server was added twice.
  3. Write `00-taskwarrant.conf` and keep what stood there before. `sshd -t` must accept it, and `sshd -T` must show the effect for every user that can log in.
  4. Reload. The login that is open stays open and waits, at most 60 seconds.
  5. A second login from here, with a few tries. If it works, `keep`. Otherwise, and also when nothing comes, everything goes back.
- **A second run finds everything done** and says so.

## Security

What an attacker controls: the arguments of an agent, and everything a server that was broken into prints.

| Attack or accident | Answer |
| --- | --- |
| The new settings shut out TaskWarrant | the second login fails, and the server takes them back |
| A stop, a lock, a crash or a lost network in the middle | the server hears nothing and takes them back |
| They shut **you** out | refused without another key. That a key is there doesn't prove that you still have it: it shows whose it is and when it was last used, as far as the log knows, and `undo` stays |
| The server itself restarts within those seconds | **not stopped:** the new settings stay, without the proof. They passed the test, and the next run proves them |
| Your provider's console needs a password | not touched. Only logins over the network change |
| A password in the output of a study | what may hold one is never read. Tests plant some at each such place and look for them |
| The output is a map of the server, and the agent's provider sees it | **so it is,** as with every output. Don't trust `study-server` where that is not wanted |
| An agent undoes it, or runs it at the wrong time | possible, as with every script that you trusted. `unlock --read-only` leaves only the first two |
| A server that was broken into says that all is well, or gives orders | **not stopped.** A check from inside can't prove that nobody is inside. The page for agents says so |
| The notes lie in a public repository by mistake | the page for agents says private, and no secrets. TaskWarrant can't check it |

## Tasks

- [x] **1. `secure-logins`,** first, because it can do the most harm
  - Files: new `library/secure-logins/`, `.gitignore`, `.gitattributes`
  - Proof: the trials above with the finished script, from Windows and Linux, on Debian 12 and 13, Ubuntu 22.04 and 24.04, Alpine, Fedora, Rocky 9 and Alma 10; the reload with systemd and with OpenRC; undo; a second run; an own file there before; no key of anybody else; `Match`, cloud-init and no `Include` line
- [x] **2. `npm run library`:** starts containers that are thrown away, and runs the scripts through a real `twarrantd` against them. By hand, because it needs Docker and the network
  - Files: new `scripts/library.ts`, `docs/development.md`
- [x] **3. `servers add` for these systems**
  - Files: `src/cli/server-login.ts`, `src/cli/server-look.ts`, `contracts/v1/service.md`
  - Do: the block also for Alpine; for a server without the hybrid exchange say both reasons, too old or switched off, with the command for the second
  - Proof: the block twice on each system, then a login and `sudo -n`; Rocky 9 before and after the command
- [x] **4. `study-server`**
  - Files: new `library/study-server/`
  - Proof: planted passwords in containers, cron, nginx, services and compose files never show up; a large server stays below 20 KiB; without `sudo`
- [x] **5. `check-server`**
  - Files: new `library/check-server/`
  - Proof: for each point a server where it is `OK`, one where it is a `PROBLEM`, and one where it can't be seen
- [x] **6. `automatic-updates`**
  - Files: new `library/automatic-updates/`
  - Proof: on and undone on each system; a package manager that is busy; what the server had set before
- [x] **7. `twarrant help servers`:** how an agent gets to know a server, what belongs into the overview and what never does, in which order to repair, and when to ask you
  - Files: new `src/cli/guide-servers.ts`, `src/cli/main.ts`, `contracts/v1/cli.md`. The page about scripts gets the way of a change that takes itself back
- [x] **8. In `npm test`:** all in `library/` are right for `twarrant scripts`, their parts for the server run against programs that only pretend, and the package contains them
  - Files: `tests/integration/`, `tests/guards/`, `package.json`, `scripts/smoke.ts`
- [x] **9. Real clients** with your quota: Claude Code and Codex get "get to know this server and secure it", against a container
- [x] **10. Your first server.** Handed over: you begin with `study-server` and `check-server`. I see neither the address nor the output, unless you show me
- [x] **Docs:** design, threat model, README, `AGENTS.md`
- [x] **Roadmap review**

## Not in this plan

- **Plan 3:** the same over many servers in one call
- Changing the firewall (decision 5), `fail2ban` (little use without passwords), another port for `ssh`
- Repairing what `check-server` finds in Docker, nginx or databases: an agent writes a script for that server, and you trust it
- Upgrading a whole system, as before
- A short command that trusts the library where TaskWarrant was installed as a package, without this repository: phase 6
- openSUSE, Arch and others for the two scripts that change something: when one is needed
- Running the check by itself every week: with the agents on servers, [kept in mind](../../roadmap.md#kept-in-mind)
- The complete lists such as CIS: hundreds of points, and nobody reads them. Lynis does that well, and can be run beside it

## Changes while building

All on 2027-01-01:

- **Scripts share parts,** so they lie flat in `library/`, and what runs on a server in `library/server/`: who can log in (`people.sh`), open ports (`ports.sh`), whether updates are on (`updates.sh`).
- **`npm run library` uses the runner of the service,** not a whole `twarrantd`. The check with real clients uses one.
- **A reload also loads what somebody else changed and never loaded.** So `secure-logins` first looks whether the settings on the disk let TaskWarrant in.
- **The second login could be answered by the old settings,** so it also asks without a key what the server takes.
- **Alpine:** `netstat` shows a piece of the command line, so names come from `/proc/<pid>/comm`. Its `timeout` leaves a helper for a second, which would have held the lock.
- **`AuthorizedKeysCommand` is no reason to refuse,** other than planned. Some providers set it in all their images, and keys in files go on working beside it.
- **An independent review found twelve faults,** most of them by trying, in situations that no case had. All are fixed, each with a case that fails without the fix. The worst:
  - Somebody with one command of `sudo`, or a key that gives no shell, counted as a person who could repair the server. Now it takes all rights that they can really use.
  - Passwords for a certain address were missed in `Keyword=value`, and in files that are included twice over or inside a `Match`.
  - `undo` emptied `sshd_config` when somebody had changed our end line. Now it changes nothing then.
  - `check-server` took a check that failed for `OK`, and one rule against one address for a firewall.
  - `automatic-updates` took settings that nothing starts for done, and `undo` didn't bring back timers as they were.
- **A second review, only of `secure-logins`, found six more,** all by trying: a full `/run` could empty `sshd_config`; the last rule of `sudo` and `doas` decides; a broken key, one that sshd refuses,
  one that counts from a single place, and our own key under another name counted as a way in. All are fixed, with cases.
- **Real clients, on 2027-01-01:** Claude Code 2.1.358 and Codex 0.180.0 were told to get to know a server and to secure it. Each ran the four scripts in the right order, checked again, wrote an overview without a
  secret, and named what was left. Claude Code found that Docker had opened a port that `check-server` didn't see, so Docker is asked now too.

**Not tried:** a real server, the rules of SELinux, and a server with real Docker: a program that pretends stands for it, and what it is asked was compared with a real one. That an old encryption is a `PROBLEM` can't be tested through a normal login.

## Review notes

- **Round 1, all angles:** a timer on the server that takes a change back would break the rule that nothing goes on after a script, and could be left behind. Waiting for a word needs none. The second login
  proves only that TaskWarrant gets in, not you: hence decision 3 and `undo`. A drop-in named `99-…` has no effect beside cloud-init (tried).
- **Round 2, over the changes:** the first login after a reload is refused for a moment (tried), so without tries every change would have been taken back. Taking back must bring
  the file of an earlier run back, not delete it. The same server under two names would run two changes at once, hence the lock there.
- **Round 3, scope:** the firewall went out, because its accidents are not noticed by a second login.
- **Round 4:** nothing new.
- **Round 5, after the owner's wish for more systems:** tried instead of assumed. The block fails on Alpine, and our words about Rocky 9 are wrong, hence task 3. Parts for the server can't use Bash or `ss`.
- **Round 6:** nothing new.
- **Round 7, over the finished scripts:** two independent reviews, see [above](#changes-while-building). Both found faults that the trials had not.
- **Verdict:** ready
