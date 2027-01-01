---
type: reference
title: Threat model
updated: 2027-01-01
scope: [security]
related: [audit-20261228-phase-1, design, project-brief, roadmap, plan-20261228-real-clients-and-threat-model]
---

# Threat model

What can go wrong when an agent works through TaskWarrant, what stops it today, and
what doesn't yet. It describes the code as it is: **agents run trusted scripts on real servers. The service keeps the logins and
secrets for them, encrypted while it is locked.**

Three rules keep this page honest:

- **Stopped** means that a test shows it, and links to that test.
- Everything else says **not yet**, with the [phase](roadmap.md#phases) that brings it,
  or **never**, with the reason.
- What a model does or refuses never counts as protection.

## What is protected

1. **Credentials:** no agent ever holds one.
2. **Targets:** nothing happens there that the operator didn't grant.
3. **The operator's decision:** nobody else opens a session, widens a warrant or
   undoes a lock.
4. **The record:** afterwards the operator can see what was done and what was refused.
5. **The vault:** addresses, logins and secrets of the servers.
6. **The sign-in:** the password, the secret of the codes, the recovery codes, and which passkeys count.

## Who attacks

| Who | What they hold |
| --- | --- |
| **Misled agent** | the tools, and the best intentions; something it read told it what to do |
| **Hostile client** | the pipe to our server: any bytes, at any pace |
| **Neighbour** | another program under the operator's account, an agent with a shell included |
| **Web page** | any page you visit: it can send requests to `localhost`, and show what looks like ours |
| **Lying target** | the answer of a server that was taken over |
| **Tampered supply** | a package, an action or a compiler that isn't what was reviewed |
| **Hurried operator** | every right, and little time to read |

**Trusted, and what follows if that is wrong:** the operator, an administrator of the
machine, Node and the operating system. Whoever controls one of these controls
TaskWarrant.

## Attacks

### By a misled agent or a hostile client

| Attack | Today | What is left |
| --- | --- | --- |
| Run a script that isn't trusted or open, on another target, or with other arguments | **Stopped:** everything that no single warrant covers is [denied](../tests/unit/core/policy/decide.test.ts), and it [never reaches a target](../tests/unit/service/sessions.test.ts) | A warrant that is too wide is still a warrant |
| Unlock, approve, widen a warrant or lengthen a session | **Stopped:** the service [starts locked](../tests/integration/sign-in.contract.test.ts), [no tool](../tests/unit/mcp/tools.test.ts) does it, and the client's object [has no way there](../tests/unit/service/sessions.test.ts) | |
| Lengthen a session by setting the computer's clock back | **Stopped:** [time that passes counts](../tests/unit/service/sessions.test.ts), whatever the clock says | Who may set the clock is an administrator anyway |
| Claim to be somebody else | **Stopped:** a name counts only [with its key](../tests/unit/local/pipe.test.ts), the name a client gives in MCP is [never read](../tests/fixtures/v1/mcp.json), and another client's plans and jobs [look like ones that don't exist](../tests/integration/service.process.test.ts) | Who can read the other's key file is the other: see [below](#by-a-neighbour-under-the-same-account) |
| Go on after its key was removed | **Stopped** at [its next call](../tests/unit/daemon/daemon.test.ts), and a session kept from before [doesn't help](../tests/unit/local/pipe.test.ts) | Its jobs run to their own end, unless the operator locks |
| Reach the operator's side over the pipe | **Stopped:** an agent's connection has [five calls and no other](../tests/unit/link/service-end.test.ts); the operator's gives nothing away [before a sign-in](../tests/unit/daemon/sign-in.test.ts) | |
| Disturb other agents or keep a lock out, with the key of an agent | **Stopped:** [a flood](../tests/unit/daemon/daemon.test.ts) meets a limit per name, [silent connections](../tests/unit/local/pipe.test.ts) push out only each other, a lock [has no limit](../tests/unit/link/service-end.test.ts), and there is a limit on [connections](../tests/unit/daemon/visitors.test.ts) | A flood costs processor time, and a lock can take seconds to get through. A program with a shell can do [more](#by-a-neighbour-under-the-same-account) |
| Make an agent believe that a job didn't start | **Stopped:** a lost answer is [`unknown`](../tests/unit/link/agent.test.ts) | After a restart the agent can't find out, but the operator can: `twarrant audit <plan>` [knows it](../tests/integration/audit.contract.test.ts) |
| Find out what exists by trying | **Stopped:** a refusal [doesn't say why](../tests/unit/core/policy/decide.test.ts) | An agent sees everything it was granted; how long an answer takes was not measured |
| Get a second run out of one plan | **Stopped:** it [starts once](../tests/unit/service/jobs.test.ts) and a permit [works once](../tests/unit/broker/broker.test.ts) | An agent can always plan again. Nothing limits how often. One that changes something runs [once at a time](../tests/unit/service/scripts.test.ts) on a target, but one that left something running doesn't hold back the next |
| Do harm with what is allowed | **Never** fully: whoever may restart a service can do it at the worst moment | Only scripts that the operator has read, `--read-only`, `--only`, `--on`, short ends |
| Confuse the parser: duplicate keys, broken Unicode, deep nesting, huge numbers | **Stopped:** [refused](../tests/unit/kit/json/parse.test.ts), and [answered without repeating it](../tests/fixtures/v1/mcp.json) | |
| Fill the memory with one endless line or thousands of requests | **Stopped:** [a fixed buffer](../tests/unit/wire/lines.test.ts), [a pace and a limit on calls](../tests/unit/cli/mcp.test.ts), and at most 100 plans and jobs [per client](../tests/unit/service/jobs.test.ts), and [five groups](../tests/unit/service/groups.test.ts) | Requests that aren't tool calls have no pace. They only cost processor time |
| Stop reading, so that writing blocks and no time limit or lock works | **Stopped:** [it ends by itself](../tests/integration/mcp.process.test.ts) | |
| Change a script that is trusted, and run it | **Stopped:** [our copy](../tests/unit/daemon/agents.test.ts) runs, whatever lies in the repository | |
| Get a new version run that you didn't expect | **Stopped:** it is trusted first, by you. A plan of the version before is [`outdated`](../tests/integration/agents.process.test.ts), and with `--read-only` one that begins to change something [is closed](../tests/unit/core/policy/decide.test.ts) | |
| Reach a closed server by naming many | **Stopped:** each of them [is decided by itself](../tests/unit/service/groups.test.ts), at the plan and again at its turn, and with [`--on`](../tests/unit/daemon/agents.test.ts) a server that is added later stays closed | |
| Change many servers with one call | **Stopped:** only a script that says that it only reads [takes several](../tests/unit/service/groups.test.ts) | It can plan one after the other, and a script can lie about what it changes. You have read it |
| Go on with a group after a lock, an `untrust` or the removal of a server | **Stopped:** [what waits is dropped](../tests/unit/service/groups.test.ts) before what runs is told to stop | |
| Use up all places for jobs | **Stopped:** [16 of 32](../tests/integration/agents.process.test.ts) for one agent | Two agents together can. A lock ends them |
| Vanish and leave a job running | On purpose: [it goes on](../tests/integration/service.process.test.ts) to its own time limit, and a lock ends it. In a demo of its own [the session locks](../tests/integration/mcp.process.test.ts) | If the service is killed, [its scripts end too](../tests/integration/agents.process.test.ts) |
| Flood the audit log until the interesting entries are gone | **Stopped:** each agent has [a share of its own](../tests/unit/audit/writer.test.ts), nothing younger than 90 days makes room, and refusals are counted | It can hide what it was refused behind [100 made-up names](../tests/unit/audit/limits.test.ts) an hour, not that it was refused. An agent that fills its share stops itself |
| Run a job that isn't in the log | **Stopped:** it is [on the disk first](../tests/unit/daemon/log.test.ts), or it doesn't start | It has the [checksum](../tests/unit/daemon/agents.test.ts) of what ran, but neither the arguments nor the output |

### By a neighbour under the same account

| Attack | Today | What is left |
| --- | --- | --- |
| Read a key in the data folder, and be that agent or lock | **Not stopped.** Other accounts [can't read it](../tests/unit/local/folder.test.ts): Linux checks that; on Windows it depends on the folder, and the usual one is closed | **Never** in the simple mode. A key keeps agents apart by mistake, not by force. The protected mode of phase 5 ends it for the service's own files |
| Make itself a key with `twarrant clients add` | It can, and **gets nothing:** a key [opens nothing](../tests/integration/sign-in.contract.test.ts) until an unlock names it, and it is shown as new | A hurried operator with `--all` |
| Guess the password or the codes over the pipe | **Slowed:** one attempt [at a time](../tests/unit/sign-in/sign-in.test.ts), a second for each wrong one, and a growing pause for codes. Every attempt is [counted](../tests/unit/daemon/sign-in.test.ts), and the operator is told at the next sign-in | It can keep the operator from unlocking by asking all the time, never from locking |
| Copy the file of the sign-in | [Nothing secret](../tests/unit/sign-in/sealed-file.test.ts) can be read in it without the password | It can guess as fast as Argon2id lets it. With the password it has the secret of the codes too |
| Replace the file of the sign-in by one of its own, and unlock | It opens **no server:** the key of the vault is [in the seal](../tests/unit/sign-in/sealed-file.test.ts) of the old file. The log shows a setup, unless it changes that too | **Never** in the simple mode |
| Copy the vault, put an old one back, or damage it | **Stopped:** [useless](../tests/unit/vault/vault.test.ts) without the password, an old one doesn't fit the seal, and with a damaged one [nothing opens](../tests/unit/daemon/server-desk.test.ts) | It can delete it. Then only a [backup](design.md#backup) helps, or the originals in your password manager |
| Read or change the copies of a [backup](design.md#backup) | **Stopped:** without the recovery key they show only when and where they were made, and [every changed bit](../tests/unit/vault/copy.test.ts) is noticed | It can delete them all, or only the newest. [Renaming an old one](../tests/unit/cli/backup-folder.test.ts) doesn't help. A restore says from when it is and [what would be lost](../tests/unit/daemon/backup.test.ts) |
| List the servers while it is unlocked | It sees names, addresses, users and the names of secrets, [never a value or a key](../tests/unit/daemon/servers.test.ts) | On purpose: agents see the names anyway, and the rest stands in most `~/.ssh` folders |
| Stop the service, wait in its place with the operator's key, and take the password and a code from the real `twarrant unlock` | **Not stopped,** and neither is a false prompt | **Never** in the simple mode |
| Begin a sign-in of its own and open the page for you | To change the password or the second factor: **stopped,** the page wants [two words](../tests/unit/sign-in/page-attempt.test.ts) that only its own terminal got, and [doesn't show them](../tests/integration/page.contract.test.ts). For an unlock: **not stopped,** only shown, by other words than yours | If you sign in there for an unlock, it can unlock, and a notice tells of it. It can also show you its words in a false terminal. **Never sign in on a page that you didn't just open yourself** |
| Answer for you while you are at the page | **Stopped:** everything needs [the ticket](../tests/unit/sign-in/page-attempt.test.ts), which only [the link of your terminal](../tests/integration/page.contract.test.ts) gives, once | It can read the link where programs are listed, and be faster: then your page says that the link was used. Or it begins sign-ins of its own, which end yours. Then type into the terminal |
| Hand in a passkey of its own while you add one | **Stopped** by the same ticket, and one is added only [after a sign-in on that page](../tests/unit/daemon/desk-page.test.ts) | |
| Steer the browser, read its memory, or be an extension in it | **Not stopped.** It sees the password. A passkey takes your finger each time | **Never:** the browser is yours, and so is everything in it |
| Take the port of the page | **Stopped** while the service runs: [both addresses](../tests/unit/page/listen.test.ts) are held, or there is none and the service says so | Before the service starts, or once it has been stopped, a false page can wait there |
| Learn from the log that a code was wrong, and so that the password was right | **Not stopped.** The operator needs that line more | The protected mode of phase 5 closes the log |
| Read, change or delete the audit log | **Not stopped.** A changed file is [noticed only if it makes no sense](../tests/unit/audit/file.test.ts) | **Never** in the simple mode. It tells an agent with a shell which targets exist and why it was refused. The protected mode of phase 5 takes the file out of its reach |
| Bury a notice, or keep it from you | Refusals of many agents [become one line](../tests/unit/notices/watch.test.ts), and so does [a list](../tests/unit/notices/what.test.ts) | **Not stopped:** it can close the window, or change the log. `twarrant unlock` counts again what is in there |
| Hold the audit log so that nothing can be written | No job starts, a lock [works at once](../tests/unit/daemon/log.test.ts), and the gap is recorded | **Never** in the simple mode |
| Take the place of the service and wait for agents | **Stopped** for whoever doesn't have the key: [nothing is sent](../tests/unit/local/pipe.test.ts) before the service has proven itself, a certificate counts for nothing, also when another account does it | The name can be taken, and then the service says that it can't start |
| Keep `twarrant lock` out by opening the pipe thousands of times, from many processes | **Not stopped** on Windows: with 4,800 at once a lock gave up after half a minute, and said so. With 800 it took up to 13 seconds (tried on 2026-12-30) | **Never** in the simple mode, because the same program could end the service. Ctrl+C in the window of `twarrantd` locks without the pipe |
| Stop or suspend the service | **Not stopped.** Agents then [get no answer](../tests/unit/link/agent.test.ts), and nothing new starts | **Never** in the simple mode |
| Change our files, or read our memory | **Not stopped** | **Never** in the [simple mode](design.md#local-vault): programs of one account aren't separated. The protected mode of phase 5 keeps the service and the vault out of reach |
| Go around TaskWarrant with credentials lying elsewhere, such as an SSH key in the home folder | **Not stopped** | **Never:** we can only guard what is given to us. Take such keys away from the agent's machine |
| Read tokens that a client leaves in our environment (Claude Code 2.1.358 does) | We [never pass them on](../tests/integration/mcp.process.test.ts), but they are in our process | Whoever can read our environment can read the client's too |

### By a script, or whoever can change one

Each runs on the operator's computer. One with `login: ssh` also gets into the server that it was started for.

| Attack | Today | What is left |
| --- | --- | --- |
| Change a script that is trusted | **Stopped:** its [checksum](../tests/unit/core/scripts/script.test.ts) is another one then, also when only a file that it uses was changed | |
| Change it while you read it | **Stopped:** what was [shown](../tests/integration/scripts.contract.test.ts) is what is kept | |
| Trust one without you, or put an old list back | **Stopped:** it takes a [sign-in for exactly that](../tests/unit/daemon/script-desk.test.ts), and the checksum of the list is [in its seal](../tests/unit/sign-in/sealed-file.test.ts) | An old file of the sign-in revives the list of its time too, see [below](#by-a-neighbour-under-the-same-account) |
| Change our copy | **Stopped:** [every byte](../tests/unit/scripts/library.test.ts) is noticed, [right before each run](../tests/integration/agents.process.test.ts) too, and it has to be read again | |
| Make a change look small, with a false version to compare with | **Stopped:** the service [refuses](../tests/unit/daemon/trust.test.ts) if another one counts | |
| Hide something from the reader | **Stopped:** [long lines are broken, not cut](../tests/unit/cli/script-text.test.ts), empty ones are counted, what can't be seen is shown, long scripts [stop on the way](../tests/unit/daemon/trust.test.ts), and [line ends and encodings](../tests/unit/core/scripts/script.test.ts) that a language reads differently are refused, in its other files too | **Not stopped:** something harmful in plain sight. Your reading is the protection |
| Reach files outside, by `..` or a link | **Stopped:** only [below its folder](../tests/unit/script-files/find.test.ts), and no links | |
| Pass code, an option or a path as an argument | **Stopped:** a script can only allow numbers, words and names that [mean nothing to Bash](../tests/unit/core/scripts/header.test.ts) | A name can be that of a command, a variable or a computer nearby. A script that runs one, or sends something there, gives the agent that choice. The names of its secrets and arguments are [refused](../tests/unit/core/scripts/running.test.ts) |
| Go on after a lock, an `untrust`, the end of the permission or its minutes | **Stopped,** all [the same way](../tests/unit/service/jobs.test.ts), with [32 at once](../tests/integration/agents.process.test.ts) too. One that is stopped while it is being started [never begins](../tests/unit/runner/run.test.ts) | |
| Go on in the background after a stop, or after the service was killed | **Stopped:** [everything that it started ends](../tests/unit/runner/run.test.ts), on Windows and Linux. Where that isn't possible, nothing starts | What another program starts for it: `docker run -d`, a scheduled task, a service of the system. On Linux also a process that makes its own session and empties its environment, one that starts itself again without a pause, and one of another account, as with `sudo`. One that hides its environment, such as `ssh-agent`, goes on, but [that is told](../tests/unit/runner/run.test.ts) |
| Read a secret in what a script printed | **Stopped:** [hidden](../tests/unit/kit/hide/hide.test.ts) as it is, in Base64, JSON, web addresses and `bash -x`, before anything is shortened | A secret that was changed in another way, such as printed backwards |
| Get at the logins of the operator through a script | It gets [none of their variables and an empty home](../tests/unit/runner/gets.test.ts) | A script that names their folder or `/usr/bin/ssh` can use them, and so can a program of Windows, its own `ssh` included, with what Windows keeps for the account. Your reading is the protection |
| Take the key of the login | **Stopped:** it is [in no file, variable or output](../tests/unit/runner/login.test.ts), and the way to have something signed ends with the script | While it runs, it can log in to this server as often as it likes. A program of the account that finds that way in the folder can too, as long as the script runs |
| Go to another server than the one it was started for | It has only [the key, the address](../tests/unit/runner/login.test.ts) and the secrets of that one | What that server itself can reach |
| Do more on the server than it says | **Not stopped:** it may do what its user may. With the user of `--new-user` that is everything | Use one without `sudo` where agents only look. The same server can be there twice |
| Lock everybody out of a server with a change of its logins | `secure-logins` of our [library](design.md#the-library) proves each change with a second login, and the server takes it back [without that proof](../scripts/lib/library/secure-logins.ts), whatever happens here. It refuses while nobody but TaskWarrant has a key | That a key is there doesn't show that its owner still has it. A script of somebody else has no such care unless you see it there |
| Go on, on the server, after a stop here | **Not stopped** for a command that prints nothing. The agent is told that [something may still run](../tests/unit/core/scripts/running.test.ts) | The guide puts `timeout` before such commands |
| Fill the memory with output | **Stopped:** [at 1 MiB](../tests/unit/runner/run.test.ts) | Memory, processor and disk that it uses itself have no limit |

### By a web page

| Attack | Today | What is left |
| --- | --- | --- |
| Send requests to our page | **Stopped:** they need [our address as origin](../tests/unit/page/listen.test.ts), which only the browser writes, and no other page can read an answer | It can see that something answers at that port |
| Point a name of its own at this computer | **Stopped:** [any other name](../tests/unit/page/listen.test.ts) gets nothing | |
| Show our page in a frame, to steer clicks | **Stopped:** the frame [stays empty](../tests/integration/page.contract.test.ts) | |
| Look like our page, on another port or elsewhere | A passkey used there [is worth nothing here](../tests/integration/page.contract.test.ts) | **Not stopped** for the password, and a password manager may offer it on every port of `localhost`. Look at the address: ours ends in `:27613`, and the terminal shows it |
| Hold all connections of the page | They are [cut off](../tests/unit/page/listen.test.ts) after five seconds, and there are sixteen | It can keep the page away, never the terminal or a lock |

### By a target

| Attack | Today | What is left |
| --- | --- | --- |
| Break the connection with special characters | **Stopped:** the largest answer [gets through](../tests/unit/link/agent.test.ts), 32 at once too | |
| Hide a credential in what a script prints | The secrets of that script are [hidden](../tests/unit/kit/hide/hide.test.ts), and the text of an error of ours [is dropped](../tests/unit/broker/broker.test.ts) | **Not stopped:** any other password, such as one in a settings file that the script shows. `twarrant trust` reminds you that agents see all that it prints |
| Stand between here and the server, or in its place | **Stopped:** the [identity that you confirmed](../tests/unit/runner/login.test.ts) must fit, or nothing is sent. A new one takes [your sign-in and a look](../tests/unit/daemon/servers.test.ts) | **Not stopped** if you confirm a false one unseen when you add the server. It is compared with what your own `ssh` knows |
| Record what goes over the network, to read it one day | **Stopped:** the key exchange is [hybrid, or there is none](../tests/unit/runner/login.test.ts) | **Not stopped** for a server marked `OLD ENCRYPTION`. Change its secrets after the upgrade |
| Use a flaw in `ssh` itself | | **Not stopped.** Keep it up to date: OpenSSH 10.7 of December 2026 closes many, and Git for Windows brings its own |
| Speak for another server, or push the others out of an answer about many | **Stopped:** who printed a line [comes from us](../tests/unit/core/jobs/together.test.ts), and each server has its even share of the room | |
| Hold up the service with very many short lines | **Stopped:** only 500 lines of each server are compared, which took [0.2 seconds](../tests/unit/core/jobs/together.test.ts) at worst | |
| Say that all is well, though somebody has broken in | **Not stopped.** `check-server` asks the server itself | It helps against carelessness, not against somebody who is in already. The page for agents says so |
| Give away a password through `study-server` | It never reads the places where they stand, and [tests plant some there](../scripts/lib/library/study-server.ts) | What it prints is still a map of the server, and the provider of the agent's model sees it |
| Put orders for the agent into the output | **Not stopped.** The tools call it data, not instructions | An agent may still obey it. That is why the warrant has to hold, and not the agent |
| Never answer | **Stopped:** [a time limit](../tests/unit/service/jobs.test.ts), and a lock [doesn't wait](../tests/unit/service/sessions.test.ts). A script that doesn't end [keeps its place](../tests/unit/service/sessions.test.ts) among the running jobs of its client, also in later sessions | `twarrant status` shows how many never confirmed since the service began; `twarrant audit --unconfirmed` [which ones](../tests/integration/audit.contract.test.ts) |

### On the way to the user

| Attack | Today | What is left |
| --- | --- | --- |
| A bad package | **Stopped** at the door: [no runtime package](../tests/guards/toolchain.test.ts), three reviewed ones for development, pinned by hash, without install scripts | A reviewed version could still be bad. Building runs the compiler |
| A bad action, or a secret taken from the checks on GitHub | **Stopped:** [pinned, reading only, without a secret](../tests/guards/workflows.test.ts), and only `npm ci` and `npm run check` may run | GitHub itself is trusted |
| A dangerous import slipped into a change | [Each folder](../tests/guards/layering.test.ts) reaches only what it is listed for, one starts [a program](../tests/unit/opener/index.test.ts), the browser, and only three files [use the process](../tests/guards/ambient-authority.test.ts) | Guards catch mistakes, not somebody who sets out to get around them |
| A cloud, or whoever gets into it, with the copies of a backup | **Stopped:** AES-256-GCM under [a random key](../tests/unit/vault/copy.test.ts) that no password stands for. Name, day and computer are readable | Whoever has the recovery key too has everything. Keep it elsewhere. A secret that was taken away here stays in older copies |
| A fake `taskwarrant` package | Nothing is published | Not yet: phase 6 |

### On the operator

| Attack | Today | What is left |
| --- | --- | --- |
| Text that changes what the terminal shows | **Stopped:** [control characters are shown, not sent](../tests/fixtures/v1/cli.json) | |
| An unlock that nobody notices | The next one [says when the last was, and with which factor](../tests/integration/notices.contract.test.ts), and an [open window](../tests/unit/notices/watch.test.ts) tells it at once | Whoever doesn't look sees nothing |
| A trick to unlock for somebody else, or for longer | What opens is [exactly what was shown](../tests/unit/daemon/sign-in.test.ts), new agents are marked, and what was [typed too early](../tests/integration/sign-in.contract.test.ts) confirms nothing | Whoever doesn't read confirms anything, scripts included |
| Look over the shoulder, or into what the terminal keeps | The password [is never shown](../tests/integration/sign-in.contract.test.ts), only stars [until Enter](../tests/unit/cli/terminal.test.ts). Secret and recovery codes are on a second screen, which most terminals don't keep | Whoever films the screen during the setup, or counts the stars |
| Get a secret out through a log, a notice, an error or the terminal | **Stopped:** [names only](../tests/unit/daemon/servers.test.ts), and no command shows a value again | |
| An address, a user or a name that `ssh` or a shell takes for something else | **Stopped:** [only signs that mean nothing there](../tests/unit/core/servers/server.test.ts), checked by the service too | |
| Use a code again | **Stopped:** [once](../tests/unit/sign-in/sign-in.test.ts), also after a restart, and with a clock that was set back | An old copy of the file, put back before a start, revives a recovery code. It takes the password too |
| Steal a session | **Stopped:** a sign-in [is no token](../tests/unit/sign-in/sign-in.test.ts), and [ends](../tests/unit/sign-in/sign-in.test.ts) with its connection, a lock or two minutes | |
| Lock the operator out for good | An interrupted change [costs nothing](../tests/unit/sign-in/changes.test.ts) | A lost password, or a lost phone together with all recovery codes. Then a new setup and a [backup](../contracts/v1/service.md#backup) help. Without one **the secrets are lost** |

## Inside one process

The agent's side, with the tools and the protocol, is a process of its own. Service and
broker still share one. The border between those two stops our own mistakes; it is **no protection against hostile code** in that process.
A [permit](design.md#how-a-request-is-decided), for example, can't be forged from
outside, but could be by code beside it. No script runs there: each has processes of its own, and only once the
operator has [trusted](design.md#scripts-and-server-notes) it.

## Keeping this up to date

A plan that adds a way in, a tool, an adapter or a channel adds its rows here. An audit
starts from this page and tries to prove it wrong.
